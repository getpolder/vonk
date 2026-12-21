import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { Client, type ClientChannel, type ConnectConfig, type PseudoTtyOptions } from 'ssh2'
import { t } from '@shared/i18n'
import type { ExecResult, Server } from '@shared/types'
import { findAgentSocket } from './sshConfig'

export interface SshDeps {
  getServer(id: string): Server | undefined
  getSecret(key: string): string | undefined
  /** Wordt aangeroepen bij het eerste contact met een server (trust on first use). */
  rememberHostKey(serverId: string, fingerprint: string): void
}

export class HostKeyMismatchError extends Error {
  constructor(server: Server, actual: string) {
    super(
      t(
        'Host key of {name} ({host}) has changed! Expected SHA256:{expected}, received SHA256:{actual}. Connection refused. Reset the fingerprint in the server settings if this is correct.',
        { name: server.name, host: server.host, expected: server.hostKeyFingerprint ?? '', actual }
      )
    )
  }
}

export function expandHome(p: string): string {
  return p.startsWith('~') ? homedir() + p.slice(1) : p
}

interface PoolEntry {
  client: Client
  ready: Promise<Client>
  lastUsed: number
  jump?: PoolEntry
}

const IDLE_MS = 5 * 60 * 1000

/**
 * Houdt SSH-verbindingen open en hergebruikt ze voor meerdere commando's.
 */
export class SshPool {
  private entries = new Map<string, PoolEntry>()
  private timer: NodeJS.Timeout

  constructor(private deps: SshDeps) {
    this.timer = setInterval(() => this.reapIdle(), 60_000)
    this.timer.unref?.()
  }

  private reapIdle(): void {
    const now = Date.now()
    for (const [id, entry] of this.entries) {
      if (now - entry.lastUsed > IDLE_MS) this.close(id)
    }
  }

  close(serverId: string): void {
    const entry = this.entries.get(serverId)
    if (!entry) return
    this.entries.delete(serverId)
    entry.client.end()
  }

  closeAll(): void {
    for (const id of [...this.entries.keys()]) this.close(id)
    clearInterval(this.timer)
  }

  async connectConfig(server: Server): Promise<ConnectConfig> {
    const config: ConnectConfig = {
      host: server.host,
      port: server.port || 22,
      username: server.username,
      readyTimeout: 20_000,
      keepaliveInterval: 15_000,
      // OpenSSH-formaat: SHA256:<base64 zonder padding>
      hostVerifier: (key: Buffer) => {
        const fingerprint = createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
        const current = this.deps.getServer(server.id)
        if (!current?.hostKeyFingerprint) {
          this.deps.rememberHostKey(server.id, fingerprint)
          return true
        }
        if (current.hostKeyFingerprint !== fingerprint) {
          lastMismatch.set(server.id, fingerprint)
          return false
        }
        return true
      }
    }

    switch (server.auth.type) {
      case 'agent':
        config.agent = process.platform === 'win32' ? 'pageant' : findAgentSocket([server.host, server.name])
        config.agentForward = false
        break
      case 'key': {
        config.privateKey = readFileSync(expandHome(server.auth.keyPath))
        const passphrase = this.deps.getSecret(`server:${server.id}:passphrase`)
        if (passphrase) config.passphrase = passphrase
        break
      }
      case 'password': {
        const password = this.deps.getSecret(`server:${server.id}:password`)
        if (!password) throw new Error(t('No password saved for {name}.', { name: server.name }))
        config.password = password
        config.tryKeyboard = true
        break
      }
    }
    return config
  }

  /** Geeft een verbonden client terug (hergebruikt een bestaande verbinding). */
  async get(serverId: string): Promise<Client> {
    const existing = this.entries.get(serverId)
    if (existing) {
      existing.lastUsed = Date.now()
      return existing.ready
    }
    const server = this.deps.getServer(serverId)
    if (!server) throw new Error(t('Unknown server {id}', { id: serverId }))

    const client = new Client()
    const entry: PoolEntry = { client, lastUsed: Date.now(), ready: Promise.resolve(client) }
    entry.ready = (async () => {
      const config = await this.connectConfig(server)
      if (server.jumpServerId) {
        if (server.jumpServerId === server.id) throw new Error(t('A server cannot be its own jump host.'))
        const jumpClient = await this.get(server.jumpServerId)
        config.sock = await new Promise<ClientChannel>((resolve, reject) =>
          jumpClient.forwardOut('127.0.0.1', 0, server.host, server.port || 22, (err, ch) =>
            err ? reject(err) : resolve(ch)
          )
        )
      }
      return new Promise<Client>((resolve, reject) => {
        client
          .on('ready', () => resolve(client))
          .on('error', (err) => {
            this.entries.delete(serverId)
            const mismatch = lastMismatch.get(server.id)
            if (mismatch) {
              lastMismatch.delete(server.id)
              reject(new HostKeyMismatchError(this.deps.getServer(server.id) ?? server, mismatch))
            } else {
              reject(err)
            }
          })
          .on('close', () => this.entries.delete(serverId))
          .on('keyboard-interactive', (_n, _i, _l, prompts, finish) => {
            finish(prompts.map(() => config.password ?? ''))
          })
          .connect(config)
      })
    })()
    this.entries.set(serverId, entry)
    try {
      return await entry.ready
    } catch (err) {
      this.entries.delete(serverId)
      throw err
    }
  }

  /** Voert een commando uit; stdin is optioneel. */
  async exec(
    serverId: string,
    command: string,
    opts: {
      stdin?: string
      timeoutMs?: number
      signal?: AbortSignal
      onData?: (chunk: string) => void
      /** Met een pty: afbreken stuurt dan SIGHUP naar het proces (signalen negeren veel sshd's). */
      pty?: { cols: number; rows: number }
    } = {}
  ): Promise<ExecResult> {
    const client = await this.get(serverId)
    const started = Date.now()
    return new Promise<ExecResult>((resolve, reject) => {
      const execOpts = opts.pty ? { pty: { term: 'xterm-256color', cols: opts.pty.cols, rows: opts.pty.rows } } : {}
      client.exec(command, execOpts, (err, stream) => {
        if (err) {
          // Verbinding kan stilletjes zijn weggevallen: opnieuw proberen bij een volgende call.
          this.close(serverId)
          return reject(err)
        }
        let stdout = ''
        let stderr = ''
        let finished = false
        const timer = opts.timeoutMs
          ? setTimeout(() => {
              if (finished) return
              finished = true
              stream.signal('KILL')
              stream.close()
              resolve({
                stdout,
                stderr: `${stderr}\n${t('[vonk] Timeout after {s}s – process stopped.', { s: Math.round(opts.timeoutMs! / 1000) })}`,
                exitCode: null,
                durationMs: Date.now() - started
              })
            }, opts.timeoutMs)
          : undefined
        let aborted = false
        opts.signal?.addEventListener('abort', () => {
          aborted = true
          stream.signal('KILL')
          stream.close()
        })
        stream.on('data', (d: Buffer) => {
          const text = d.toString('utf8')
          stdout += text
          opts.onData?.(text)
        })
        stream.stderr.on('data', (d: Buffer) => {
          const text = d.toString('utf8')
          stderr += text
          opts.onData?.(text)
        })
        stream.on('close', (code: number | null) => {
          if (finished) return
          finished = true
          if (timer) clearTimeout(timer)
          if (aborted) stderr += `\n${t('[vonk] Cancelled.')}`
          resolve({ stdout, stderr, exitCode: aborted ? null : (code ?? null), durationMs: Date.now() - started })
        })
        if (opts.stdin !== undefined) stream.end(opts.stdin)
        else stream.end()
      })
    })
  }

  /** Opent een interactieve shell (voor de ingebouwde terminal). */
  async shell(serverId: string, pty: PseudoTtyOptions): Promise<ClientChannel> {
    const client = await this.get(serverId)
    return new Promise((resolve, reject) =>
      client.shell(pty, (err, stream) => (err ? reject(err) : resolve(stream)))
    )
  }
}

const lastMismatch = new Map<string, string>()
