import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { McpHost } from '../src/main/mcp/server'
import type { ApprovalRequest } from '../src/shared/types'
import { LARAVEL_PATH, makeEnv } from './helpers'

const env = makeEnv()
const approvals: Omit<ApprovalRequest, 'id'>[] = []
let approve = true
const port = 17000 + Math.floor(Math.random() * 2000)
env.store.updateSettings({ mcp: { enabled: true, port, token: 'test-token' } })
const host = new McpHost(env.store, env.executor, async (req) => {
  approvals.push(req)
  return approve
})

async function connect(token = 'test-token') {
  const client = new Client({ name: 'vitest-agent', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } }
    })
  )
  return client
}

const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text)
const json = (r: unknown) => JSON.parse(text(r))

beforeAll(async () => {
  await host.start()
  expect(host.getStatus().running).toBe(true)
})
afterAll(async () => {
  await host.stop()
  env.pool.closeAll()
})

describe('MCP-server', () => {
  it('weigert verkeerde tokens', async () => {
    await expect(connect('fout')).rejects.toThrow()
  })

  it('weigert verzoeken met een Origin-header (browser)', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', Origin: 'https://evil.example', 'content-type': 'application/json' },
      body: '{}'
    })
    expect(res.status).toBe(403)
  })

  it('biedt de verwachte tools aan', async () => {
    const client = await connect()
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['artisan', 'db_query', 'laravel_about', 'list_snippets', 'list_targets', 'read_log', 'run_command', 'run_snippet', 'run_tinker'].sort()
    )
    await client.close()
  })

  it('verbergt sites met toegang "off"', async () => {
    env.addLocalSite({ name: 'geheim', path: '/tmp', mcpAccess: 'off' })
    const client = await connect()
    const targets = json(await client.callTool({ name: 'list_targets', arguments: {} }))
    expect(targets.sites.map((s: { name: string }) => s.name)).not.toContain('geheim')
    const r = await client.callTool({ name: 'run_tinker', arguments: { sites: ['geheim'], code: '1' } })
    expect(r.isError).toBe(true)
    await client.close()
  })
})

describe.skipIf(!LARAVEL_PATH)('MCP-server met Laravel-app', () => {
  const confirmSite = LARAVEL_PATH ? env.addLocalSite({ name: 'shop', mcpAccess: 'confirm', environment: 'production' }) : null
  LARAVEL_PATH && env.addLocalSite({ name: 'readonly-app', mcpAccess: 'read' })

  it('run_tinker vraagt akkoord bij "confirm" en logt de client', async () => {
    approve = true
    approvals.length = 0
    const client = await connect()
    const r = await client.callTool({ name: 'run_tinker', arguments: { sites: ['shop'], code: 'collect([1,2,3])->sum()' } })
    expect(r.isError).toBeFalsy()
    expect(json(r).result).toBe(6)
    expect(approvals).toHaveLength(1)
    expect(approvals[0]).toMatchObject({ client: 'vitest-agent', environment: 'production', language: 'php' })
    expect(env.store.activityLog[0]).toMatchObject({ source: 'mcp', client: 'vitest-agent', status: 'ok' })
    await client.close()
  })

  it('afgewezen akkoord geeft een fout', async () => {
    approve = false
    const client = await connect()
    const r = await client.callTool({ name: 'run_tinker', arguments: { sites: [confirmSite!.id], code: '1' } })
    expect(r.isError).toBe(true)
    expect(text(r)).toContain('afgewezen')
    expect(env.store.activityLog[0].status).toBe('denied')
    approve = true
    await client.close()
  })

  it('"read" mag info ophalen maar geen code uitvoeren', async () => {
    approvals.length = 0
    const client = await connect()
    const about = await client.callTool({ name: 'laravel_about', arguments: { site: 'readonly-app' } })
    expect(about.isError).toBeFalsy()
    expect(text(about)).toMatch(/Laravel Version|laravel_version|environment/i)

    const rows = await client.callTool({
      name: 'db_query',
      arguments: { site: 'readonly-app', sql: 'select count(*) as n from users where id > ?', bindings: [0] }
    })
    expect(rows.isError).toBeFalsy()
    expect(json(rows).rows[0]).toHaveProperty('n')

    const del = await client.callTool({ name: 'db_query', arguments: { site: 'readonly-app', sql: 'delete from users' } })
    expect(del.isError).toBe(true)

    const tinker = await client.callTool({ name: 'run_tinker', arguments: { sites: ['readonly-app'], code: '1' } })
    expect(tinker.isError).toBe(true)
    expect(text(tinker)).toContain('Geen toestemming')

    const routes = await client.callTool({ name: 'artisan', arguments: { site: 'readonly-app', command: 'route:list --json' } })
    expect(routes.isError).toBeFalsy()
    const migrate = await client.callTool({ name: 'artisan', arguments: { site: 'readonly-app', command: 'migrate:fresh' } })
    expect(migrate.isError).toBe(true)
    expect(approvals).toHaveLength(0)
    await client.close()
  })

  it('read_log leest het nieuwste logbestand', async () => {
    await env.executor.tinker({ serverId: 'local', siteId: confirmSite!.id }, "Log::error('vonk-test-marker'); 1")
    const client = await connect()
    const r = await client.callTool({ name: 'read_log', arguments: { site: 'readonly-app', lines: 50, grep: 'vonk-test-marker' } })
    expect(text(r)).toContain('vonk-test-marker')
    await client.close()
  })

  it('run_tinker op meerdere sites tegelijk', async () => {
    const client = await connect()
    env.store.saveSite({ ...env.store.all.sites.find((s) => s.name === 'readonly-app')!, mcpAccess: 'full' })
    const r = await client.callTool({ name: 'run_tinker', arguments: { sites: ['shop', 'readonly-app'], code: "config('app.name')" } })
    const out = json(r)
    expect(out).toHaveLength(2)
    expect(out.every((o: { ok: boolean }) => o.ok)).toBe(true)
    await client.close()
  })
})
