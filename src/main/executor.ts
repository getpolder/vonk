import { spawn } from 'node:child_process'
import { open, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  LOCAL_SERVER_ID,
  rollbackPolicy,
  type ExecResult,
  type LogChunk,
  type LogFile,
  type RunOutcome,
  type Server,
  type Site,
  type SiteSchema,
  type Target,
  type TinkerOptions,
  type TinkerResult
} from '@shared/types'
import { parseArtisanList, type ArtisanCommand } from '@shared/artisan'
import { t } from '@shared/i18n'
import introspectSource from './laravel/introspect.php?raw'
import { buildRunnerScript, localQuote, parseRunnerOutput, shq, tinkerCommand } from './laravel/tinker'
import type { SshPool } from './ssh/pool'
import type { Store } from './store'

export interface ResolvedTarget {
  server: Server | null // null = lokaal
  site: Site | null
  label: string
}

export { READ_ONLY_ARTISAN } from '@shared/artisan'

/** Live uitvoer en afbreken voor langlopende commando's. */
export interface StreamOptions {
  onData?: (chunk: string) => void
  signal?: AbortSignal
}

export class Executor {
  constructor(
    private store: Store,
    private pool: SshPool
  ) {}

  resolve(target: Target): ResolvedTarget {
    const site = target.siteId ? this.store.getSite(target.siteId) ?? null : null
    if (target.siteId && !site) throw new Error(t('Unknown site {id}', { id: target.siteId }))
    const serverId = site?.serverId ?? target.serverId
    if (serverId === LOCAL_SERVER_ID) {
      return { server: null, site, label: site ? t('{name} (local)', { name: site.name }) : t('Local') }
    }
    const server = this.store.getServer(serverId)
    if (!server) throw new Error(t('Unknown server {id}', { id: serverId }))
    return { server, site, label: site ? `${site.name} @ ${server.name}` : server.name }
  }

  private get timeoutMs(): number {
    return this.store.all.settings.execTimeoutSec * 1000
  }

  /** Lage-niveau uitvoering: commando (+stdin) lokaal of via SSH. */
  async raw(
    resolved: ResolvedTarget,
    command: string,
    opts: { cwd?: string; stdin?: string; timeoutMs?: number; env?: Record<string, string>; pty?: { cols: number; rows: number } } & StreamOptions = {}
  ): Promise<ExecResult> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs
    const { onData, signal } = opts
    if (resolved.server) {
      const env = Object.entries(opts.env ?? {})
        .map(([k, v]) => `${k}=${shq(v)} `)
        .join('')
      const full = opts.cwd ? `cd ${shq(opts.cwd)} && ${env}${command}` : `${env}${command}`
      return this.pool.exec(resolved.server.id, full, { stdin: opts.stdin, timeoutMs, onData, signal, pty: opts.pty })
    }
    return runLocal(command, { cwd: opts.cwd, stdin: opts.stdin, timeoutMs, env: opts.env, onData, signal })
  }

  async shell(target: Target, command: string): Promise<ExecResult> {
    const r = this.resolve(target)
    return this.raw(r, command, { cwd: r.site?.path })
  }

  async tinker(target: Target, code: string, options: TinkerOptions = {}): Promise<TinkerResult> {
    const r = this.resolve(target)
    if (!r.site) throw new Error(t('Tinker needs a site (Laravel project), not just a server.'))
    // Rollback afgedwongen voor deze site: geldt voor de app én voor agents.
    if (rollbackPolicy(r.site) === 'enforce') options = { ...options, rollback: true }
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

  /**
   * Artisan-commando op een site. `args` is de rest van de regel na `artisan` en gaat
   * zoals ingetypt door de shell (quotes werken dus). Met `ansi` komen de kleuren mee
   * en bepaalt `columns` de breedte van tabellen.
   */
  async artisan(
    target: Target,
    args: string,
    opts: StreamOptions & { ansi?: boolean; columns?: number; timeoutMs?: number } = {}
  ): Promise<ExecResult> {
    const r = this.resolve(target)
    if (!r.site) throw new Error(t('Artisan needs a site.'))
    const php = r.server ? shq(r.site.phpBinary) : localQuote(r.site.phpBinary)
    const flags = `--no-interaction${opts.ansi ? ' --ansi' : ''}`
    // `exec` zodat afbreken PHP zelf stopt en niet alleen de shell eromheen.
    const execPrefix = r.server || process.platform !== 'win32' ? 'exec ' : ''
    return this.raw(r, `${execPrefix}${php} artisan ${args} ${flags}`, {
      cwd: r.site.path,
      env: opts.ansi
        ? {
            // Voor mensen bedoeld: laravel/pao haalt anders kleuren weg als Vonk vanuit een agent-omgeving draait.
            PAO_DISABLE: '1',
            ...(opts.columns ? { COLUMNS: String(opts.columns) } : {})
          }
        : opts.columns
          ? { COLUMNS: String(opts.columns) }
          : undefined,
      onData: opts.onData,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
      // Via SSH een pty bij live uitvoer: alleen zo stopt afbreken ook het proces op de server.
      pty: opts.signal ? { cols: opts.columns ?? 120, rows: 40 } : undefined
    })
  }

  /** Alle (zichtbare) artisan-commando's van een site, met argumenten en opties. */
  async artisanList(target: Target): Promise<ArtisanCommand[]> {
    const r = await this.artisan(target, 'list --format=json', { timeoutMs: 60_000 })
    if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').slice(-3).join('\n') || t('artisan list failed'))
    return parseArtisanList(r.stdout)
  }

  /** Modellen, kolommen, relaties en scopes van een site, voor autocomplete. */
  async introspect(target: Target): Promise<SiteSchema> {
    const r = await this.tinker(target, introspectSource, { rollback: true })
    if (!r.ok || !r.json || typeof r.json !== 'object') {
      throw new Error(r.error ? `${r.error.class}: ${r.error.message}` : t('No schema received'))
    }
    return { ...(r.json as Omit<SiteSchema, 'fetchedAt'>), fetchedAt: Date.now() }
  }

  /** Logbestanden in storage/logs, nieuwste eerst. */
  async logFiles(target: Target): Promise<LogFile[]> {
    const r = this.resolve(target)
    if (!r.site) throw new Error(t('Reading logs needs a site.'))
    if (!r.server) {
      const dir = join(r.site.path, 'storage', 'logs')
      const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => LOG_NAME.test(n))
      const files = await Promise.all(
        names.map(async (name) => {
          const st = await stat(join(dir, name))
          return { name, size: st.size, mtime: st.mtimeMs }
        })
      )
      return files.sort((a, b) => b.mtime - a.mtime).slice(0, 30).map(({ name, size }) => ({ name, size }))
    }
    const res = await this.raw(
      r,
      `cd storage/logs 2>/dev/null || exit 0; for f in $(ls -1t -- *.log 2>/dev/null | head -n 30); do printf '%s\t%s\n' "$f" "$(wc -c < "$f" | tr -d ' ')"; done`,
      { cwd: r.site.path }
    )
    return res.stdout
      .split('\n')
      .map((l) => l.split('\t'))
      .filter(([name, size]) => name && LOG_NAME.test(name) && size)
      .map(([name, size]) => ({ name, size: Number(size) }))
  }

  /**
   * Leest een logbestand vanaf `offset`. Bij offset < 0, of als het bestand kleiner werd (rotatie),
   * begint het bij de laatste 256 KB. Geeft alleen hele regels terug.
   */
  async readLog(target: Target, file: string, offset: number): Promise<LogChunk> {
    if (!LOG_NAME.test(file)) throw new Error(t('Invalid file name'))
    const r = this.resolve(target)
    if (!r.site) throw new Error(t('Reading logs needs a site.'))
    const TAIL = 256 * 1024
    const MAX = 512 * 1024
    let size: number
    let start: number
    let data: string
    if (!r.server) {
      const handle = await open(join(r.site.path, 'storage', 'logs', file), 'r')
      try {
        size = (await handle.stat()).size
        start = offset < 0 || offset > size ? Math.max(0, size - TAIL) : offset
        const buf = Buffer.alloc(Math.min(MAX, size - start))
        const { bytesRead } = await handle.read(buf, 0, buf.length, start)
        const used = wholeLines(buf.subarray(0, bytesRead))
        return { size, start, next: start + used.length, data: used.toString('utf8'), reset: start !== offset }
      } finally {
        await handle.close()
      }
    }
    const res = await this.raw(
      r,
      `f=storage/logs/${file}; [ -f "$f" ] || { echo "${t('File not found')}" >&2; exit 1; }; ` +
        `s=$(wc -c < "$f" | tr -d ' '); o=${Math.floor(offset)}; ` +
        `if [ "$o" -lt 0 ] || [ "$o" -gt "$s" ]; then if [ "$s" -gt ${TAIL} ]; then o=$((s-${TAIL})); else o=0; fi; fi; ` +
        `echo "$s $o"; tail -c +$((o+1)) "$f" | head -c ${MAX}`,
      { cwd: r.site.path }
    )
    if (res.exitCode !== 0) throw new Error(res.stderr.trim() || t('Reading the log failed'))
    const nl = res.stdout.indexOf('\n')
    const [s, o] = res.stdout.slice(0, nl).trim().split(' ').map(Number)
    size = s
    start = o
    const body = Buffer.from(res.stdout.slice(nl + 1), 'utf8')
    const used = wholeLines(body)
    data = used.toString('utf8')
    return { size, start, next: start + used.length, data, reset: start !== offset }
  }

  /** Laatste regels van het nieuwste logbestand in storage/logs. */
  async tailLog(target: Target, lines: number, grep?: string): Promise<ExecResult & { file?: string }> {
    const r = this.resolve(target)
    if (!r.site) throw new Error(t('Reading logs needs a site.'))
    const n = Math.max(1, Math.min(5000, Math.floor(lines)))
    const filter = grep ? ` | grep -i -- ${shq(grep)}` : ''
    const cmd =
      `f=$(ls -t storage/logs/*.log 2>/dev/null | head -n1); ` +
      `if [ -z "$f" ]; then echo "${t('No log files in storage/logs')}" >&2; exit 1; fi; ` +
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

const LOG_NAME = /^[\w.-]+\.log$/

/** Tot en met de laatste newline; als er geen is maar de buffer vol zit, alles. */
function wholeLines(buf: Buffer): Buffer {
  const last = buf.lastIndexOf(0x0a)
  return last === -1 ? (buf.length >= 512 * 1024 ? buf : buf.subarray(0, 0)) : buf.subarray(0, last + 1)
}

export function runLocal(
  command: string,
  opts: { cwd?: string; stdin?: string; timeoutMs?: number; env?: Record<string, string> } & StreamOptions
): Promise<ExecResult> {
  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: opts.cwd,
      shell: true,
      windowsHide: true,
      env: opts.env ? { ...process.env, ...opts.env } : undefined
    })
    let aborted = false
    if (opts.signal) {
      if (opts.signal.aborted) child.kill('SIGKILL')
      opts.signal.addEventListener('abort', () => {
        aborted = true
        child.kill('SIGKILL')
      })
    }
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true
          child.kill('SIGKILL')
        }, opts.timeoutMs)
      : undefined
    child.stdout.on('data', (d: Buffer) => {
      const text = d.toString('utf8')
      stdout += text
      opts.onData?.(text)
    })
    child.stderr.on('data', (d: Buffer) => {
      const text = d.toString('utf8')
      stderr += text
      opts.onData?.(text)
    })
    child.on('error', (err) => {
      stderr += err.message
    })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      if (timedOut) stderr += `\n${t('[vonk] Timeout after {s}s – process stopped.', { s: Math.round(opts.timeoutMs! / 1000) })}`
      if (aborted) stderr += `\n${t('[vonk] Cancelled.')}`
      resolve({ stdout, stderr, exitCode: timedOut || aborted ? null : code, durationMs: Date.now() - started })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(opts.stdin ?? '')
  })
}
