import { afterAll, describe, expect, it } from 'vitest'
import { HostKeyMismatchError } from '../src/main/ssh/pool'
import { LARAVEL_PATH, makeEnv } from './helpers'

// Vereist een sshd op 127.0.0.1:VONK_TEST_SSH_PORT die VONK_TEST_SSH_KEY accepteert.
const PORT = Number(process.env.VONK_TEST_SSH_PORT ?? 0)
const KEY = process.env.VONK_TEST_SSH_KEY ?? ''
const USER = process.env.VONK_TEST_SSH_USER ?? 'root'

const env = makeEnv()
afterAll(() => env.pool.closeAll())

describe.skipIf(!PORT)('SSH', () => {
  const server = env.store.saveServer({
    name: 'testbox',
    host: '127.0.0.1',
    port: PORT,
    username: USER,
    auth: { type: 'key', keyPath: KEY },
    mcpAccess: 'full'
  })

  it('voert commando’s uit en onthoudt de host key', async () => {
    const r = await env.executor.shell({ serverId: server.id }, 'echo hallo; echo fout >&2; exit 3')
    expect(r).toMatchObject({ stdout: 'hallo\n', stderr: 'fout\n', exitCode: 3 })
    expect(env.store.getServer(server.id)?.hostKeyFingerprint).toMatch(/^[A-Za-z0-9+/]{43}$/)
  })

  it('hergebruikt de verbinding en ondersteunt parallelle commando’s', async () => {
    const results = await env.executor.many(
      Array.from({ length: 5 }, () => ({ serverId: server.id })),
      (t) => env.executor.shell(t, 'echo $$')
    )
    expect(results.every((r) => r.ok && r.result?.exitCode === 0)).toBe(true)
  })

  it('stuurt stdin door', async () => {
    const r = await env.pool.exec(server.id, 'wc -c', { stdin: 'abcde' })
    expect(r.stdout.trim()).toBe('5')
  })

  it('breekt af na timeout', async () => {
    const r = await env.pool.exec(server.id, 'sleep 5', { timeoutMs: 500 })
    expect(r.exitCode).toBeNull()
    expect(r.stderr).toContain('Timeout')
  })

  it('weigert een gewijzigde host key', async () => {
    env.pool.close(server.id)
    env.store.setHostKey(server.id, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')
    await expect(env.executor.shell({ serverId: server.id }, 'true')).rejects.toBeInstanceOf(HostKeyMismatchError)
    env.store.setHostKey(server.id, undefined)
    const r = await env.executor.shell({ serverId: server.id }, 'true')
    expect(r.exitCode).toBe(0)
  })

  it.skipIf(!LARAVEL_PATH)('draait tinker via SSH', async () => {
    const site = env.store.saveSite({
      serverId: server.id,
      name: 'remote-app',
      path: LARAVEL_PATH,
      phpBinary: 'php',
      environment: 'staging',
      mcpAccess: 'full'
    })
    const r = await env.executor.tinker({ serverId: server.id, siteId: site.id }, "app()->version()")
    expect(r.error).toBeNull()
    expect(r.json).toMatch(/^\d+\./)
    const log = await env.executor.tailLog({ serverId: server.id, siteId: site.id }, 5)
    expect(log.exitCode === 0 || log.stderr.includes('Geen logbestanden')).toBe(true)
  })

  it.skipIf(!LARAVEL_PATH)('streamt artisan via SSH en breekt het proces echt af', async () => {
    const { mkdirSync, rmSync, writeFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { execSync } = await import('node:child_process')
    const file = join(LARAVEL_PATH, 'app', 'Console', 'Commands', 'VonkSshSleep.php')
    mkdirSync(join(LARAVEL_PATH, 'app', 'Console', 'Commands'), { recursive: true })
    writeFileSync(
      file,
      `<?php
namespace App\\Console\\Commands;
use Illuminate\\Console\\Command;
class VonkSshSleep extends Command {
    protected $signature = 'vonk:ssh-sleep';
    public function handle() { $this->info('gestart'); sleep(30); }
}
`
    )
    try {
      const site = env.store.saveSite({
        serverId: server.id,
        name: 'remote-artisan',
        path: LARAVEL_PATH,
        phpBinary: 'php',
        environment: 'staging',
        mcpAccess: 'full'
      })
      const ctrl = new AbortController()
      let out = ''
      const started = Date.now()
      const r = await env.executor.artisan({ serverId: server.id, siteId: site.id }, 'vonk:ssh-sleep', {
        ansi: true,
        columns: 100,
        signal: ctrl.signal,
        onData: (c) => {
          out += c
          if (out.includes('gestart')) ctrl.abort()
        }
      })
      expect(out).toContain('\x1b[32mgestart')
      expect(r.exitCode).toBeNull()
      expect(Date.now() - started).toBeLessThan(10_000)
      await new Promise((res) => setTimeout(res, 500))
      // Het PHP-proces op de server moet weg zijn, niet alleen het kanaal.
      const left = execSync('pgrep -f "[a]rtisan vonk:ssh-sleep" || true').toString().trim()
      expect(left).toBe('')
    } finally {
      rmSync(file, { force: true })
    }
  }, 20_000)

  it.skipIf(!LARAVEL_PATH)('leest en volgt logs via SSH', async () => {
    const { appendFileSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const dir = join(LARAVEL_PATH, 'storage', 'logs')
    const file = join(dir, 'vonk-ssh-test.log')
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, 'regel één\n')
    try {
      const site = env.store.saveSite({
        serverId: server.id,
        name: 'remote-logs',
        path: LARAVEL_PATH,
        phpBinary: 'php',
        environment: 'staging',
        mcpAccess: 'full'
      })
      const t = { serverId: server.id, siteId: site.id }
      expect((await env.executor.logFiles(t)).find((f) => f.name === 'vonk-ssh-test.log')?.size).toBe(12)
      const first = await env.executor.readLog(t, 'vonk-ssh-test.log', -1)
      expect(first).toMatchObject({ start: 0, next: 12, data: 'regel één\n', reset: true })
      appendFileSync(file, 'twee\ndrie')
      const next = await env.executor.readLog(t, 'vonk-ssh-test.log', first.next)
      expect(next).toMatchObject({ start: 12, next: 17, data: 'twee\n', reset: false })
      writeFileSync(file, 'nieuw\n') // rotatie: bestand is kleiner geworden
      expect(await env.executor.readLog(t, 'vonk-ssh-test.log', 17)).toMatchObject({ start: 0, data: 'nieuw\n', reset: true })
    } finally {
      rmSync(file, { force: true })
    }
  })

  it('opent een interactieve shell', async () => {
    const stream = await env.pool.shell(server.id, { term: 'xterm', cols: 80, rows: 24 })
    const out = await new Promise<string>((resolve) => {
      let buf = ''
      stream.on('data', (d: Buffer) => {
        buf += d.toString()
        if (buf.includes('vonk-shell-ok')) resolve(buf)
      })
      stream.write('echo vonk-shell-$((1)) | sed s/1/ok/\n')
    })
    expect(out).toContain('vonk-shell-ok')
    stream.close()
  })
})
