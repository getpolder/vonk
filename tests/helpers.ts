import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Executor } from '../src/main/executor'
import { SshPool } from '../src/main/ssh/pool'
import { Store } from '../src/main/store'
import { LOCAL_SERVER_ID, type Site } from '../src/shared/types'

export const LARAVEL_PATH = process.env.VONK_TEST_LARAVEL ?? ''

export function makeEnv() {
  const store = new Store(mkdtempSync(join(tmpdir(), 'vonk-test-')), {
    isAvailable: () => true,
    encrypt: (s) => Buffer.from(s).toString('base64'),
    decrypt: (s) => Buffer.from(s, 'base64').toString()
  })
  const pool = new SshPool({
    getServer: (id) => store.getServer(id),
    getSecret: (k) => store.getSecret(k),
    rememberHostKey: (id, fp) => store.setHostKey(id, fp)
  })
  const executor = new Executor(store, pool)
  const addLocalSite = (patch: Partial<Site> = {}) =>
    store.saveSite({
      serverId: LOCAL_SERVER_ID,
      name: 'testapp',
      path: LARAVEL_PATH,
      phpBinary: 'php',
      environment: 'local',
      mcpAccess: 'confirm',
      ...patch
    })
  return { store, pool, executor, addLocalSite }
}
