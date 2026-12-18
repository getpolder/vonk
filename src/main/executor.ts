import { spawn } from 'node:child_process'
import { LOCAL_SERVER_ID, type ExecResult, type RunOutcome, type Server, type Site, type Target, type TinkerOptions, type TinkerResult } from '@shared/types'
import { buildRunnerScript, localQuote, parseRunnerOutput, shq, tinkerCommand } from './laravel/tinker'
import type { SshPool } from './ssh/pool'
import type { Store } from './store'

export interface ResolvedTarget {
  server: Server | null // null = lokaal
  site: Site | null
  label: string
}

/** Laravel artisan-commando's die niets wijzigen en dus onder 'read' mogen. */
export const READ_ONLY_ARTISAN = [
  'about',
  'route:list',
  'migrate:status',
  'schedule:list',
  'queue:failed',
  'queue:monitor',
  'config:show',
  'model:show',
  'db:show',
  'db:table',
  'db:monitor',
  'event:list',
  'channel:list',
  'env',
  'list',
  'inspire',
  'horizon:status',
  'pulse:check'
]

export class Executor {
  constructor(
    private store: Store,
    private pool: SshPool
  ) {}

  resolve(target: Target): ResolvedTarget {
    const site = target.siteId ? this.store.getSite(target.siteId) ?? null : null
    if (target.siteId && !site) throw new Error(`Onbekende site ${target.siteId}`)
    const serverId = site?.serverId ?? target.serverId
    if (serverId === LOCAL_SERVER_ID) {
      return { server: null, site, label: site ? `${site.name} (lokaal)` : 'Lokaal' }
    }
    const server = this.store.getServer(serverId)
    if (!server) throw new Error(`Onbekende server ${serverId}`)
    return { server, site, label: site ? `${site.name} @ ${server.name}` : server.name }
  }

  private get timeoutMs(): number {
    return this.store.all.settings.execTimeoutSec * 1000
  }

  /** Lage-niveau uitvoering: commando (+stdin) lokaal of via SSH. */
  async raw(
    resolved: ResolvedTarget,
    command: string,
    opts: { cwd?: string; stdin?: string; timeoutMs?: number } = {}
  ): Promise<ExecResult> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs
    if (resolved.server) {
      const full = opts.cwd ? `cd ${shq(opts.cwd)} && ${command}` : command
      return this.pool.exec(resolved.server.id, full, { stdin: opts.stdin, timeoutMs })
    }
    return runLocal(command, { cwd: opts.cwd, stdin: opts.stdin, timeoutMs })
  }

  async shell(target: Target, command: string): Promise<ExecResult> {
    const r = this.resolve(target)
    return this.raw(r, command, { cwd: r.site?.path })
  }

  async tinker(target: Target, code: string, options: TinkerOptions = {}): Promise<TinkerResult> {
    const r = this.resolve(target)
    if (!r.site) throw new Error('Tinker heeft een site (Laravel-project) nodig, niet alleen een server.')
    const script = buildRunnerScript({ code, ...options })
    const exec = r.server
      ? await this.raw(r, tinkerCommand(r.site.path, r.site.phpBinary), { stdin: script })
      : await runLocal(`${localQuote(r.site.phpBinary)} -d display_errors=stderr -d html_errors=0`, {
          cwd: r.site.path,
          stdin: script,
          timeoutMs: this.timeoutMs
        })
    return parseRunnerOutput(exec)
  }

  async artisan(target: Target, args: string): Promise<ExecResult> {
    const r = this.resolve(target)
    if (!r.site) throw new Error('Artisan heeft een site nodig.')
    const php = r.server ? shq(r.site.phpBinary) : localQuote(r.site.phpBinary)
    return this.raw(r, `${php} artisan ${args} --no-interaction`, { cwd: r.site.path })
  }

  /** Laatste regels van het nieuwste logbestand in storage/logs. */
  async tailLog(target: Target, lines: number, grep?: string): Promise<ExecResult & { file?: string }> {
    const r = this.resolve(target)
    if (!r.site) throw new Error('Logs lezen heeft een site nodig.')
    const n = Math.max(1, Math.min(5000, Math.floor(lines)))
    const filter = grep ? ` | grep -i -- ${shq(grep)}` : ''
    const cmd =
      `f=$(ls -t storage/logs/*.log 2>/dev/null | head -n1); ` +
      `if [ -z "$f" ]; then echo "Geen logbestanden in storage/logs" >&2; exit 1; fi; ` +
      `echo "==> $f"; tail -n ${n} "$f"${filter}`
    return this.raw(r, cmd, { cwd: r.site.path })
  }

  /** Voert hetzelfde uit op meerdere doelen tegelijk. */
  async many<T>(targets: Target[], fn: (t: Target) => Promise<T>, concurrency = 6): Promise<RunOutcome<T>[]> {
    const results: RunOutcome<T>[] = new Array(targets.length)
    let next = 0
    const worker = async () => {
      while (next < targets.length) {
        const i = next++
        const target = targets[i]
        let label = target.siteId ?? target.serverId
        try {
          label = this.resolve(target).label
          results[i] = { target, label, ok: true, result: await fn(target) }
        } catch (err) {
          results[i] = { target, label, ok: false, error: (err as Error).message }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker))
    return results
  }
}

export function runLocal(
  command: string,
  opts: { cwd?: string; stdin?: string; timeoutMs?: number }
): Promise<ExecResult> {
  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn(command, { cwd: opts.cwd, shell: true, windowsHide: true })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true
          child.kill('SIGKILL')
        }, opts.timeoutMs)
      : undefined
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')))
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')))
    child.on('error', (err) => {
      stderr += err.message
    })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      if (timedOut) stderr += `\n[vonk] Timeout na ${Math.round(opts.timeoutMs! / 1000)}s – proces afgebroken.`
      resolve({ stdout, stderr, exitCode: timedOut ? null : code, durationMs: Date.now() - started })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(opts.stdin ?? '')
  })
}
