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
