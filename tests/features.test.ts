import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { applyParams, ParamError, parseParams } from '../src/shared/params'
import { LARAVEL_PATH, makeEnv } from './helpers'

describe('scriptparameters', () => {
  it('herkent namen, types en standaardwaarden', () => {
    expect(parseParams('a {{id:int}} b {{ naam = Jan }} {{id}} {{x}}')).toEqual([
      { name: 'id', type: 'int', default: undefined },
      { name: 'naam', type: 'string', default: 'Jan' },
      { name: 'x', type: 'string', default: undefined }
    ])
  })

  it('quote waarden veilig voor shell en PHP', () => {
    expect(applyParams('echo {{msg}}', 'shell', { msg: "it's; rm -rf /" })).toBe(`echo 'it'\\''s; rm -rf /'`)
    expect(applyParams('User::where("name", {{n}})', 'tinker', { n: "O'Brien\\" })).toBe(
      `User::where("name", 'O\\'Brien\\\\')`
    )
    expect(applyParams('User::find({{id:int}})', 'tinker', { id: ' 42 ' })).toBe('User::find(42)')
    expect(applyParams('x {{n:int=10}}', 'tinker', {})).toBe('x 10')
  })

  it('weigert ongeldige of ontbrekende waarden', () => {
    expect(() => applyParams('{{id:int}}', 'tinker', { id: '1; drop' })).toThrow(ParamError)
    expect(() => applyParams('{{naam}}', 'shell', {})).toThrow(/ontbreekt/)
  })
})

describe.skipIf(!LARAVEL_PATH)('site-functies (echte Laravel-app)', () => {
  const env = makeEnv()
  afterAll(() => env.pool.closeAll())
  const modelFile = join(LARAVEL_PATH, 'app', 'Models', 'VonkTestPost.php')
  const logDir = join(LARAVEL_PATH, 'storage', 'logs')
  const logFile = join(logDir, 'vonk-test.log')
  afterAll(() => {
    rmSync(modelFile, { force: true })
    rmSync(logFile, { force: true })
  })

  it('leest modellen, kolommen, relaties en scopes', async () => {
    writeFileSync(
      modelFile,
      `<?php
namespace App\\Models;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;
class VonkTestPost extends Model {
    public function author(): BelongsTo { return $this->belongsTo(User::class); }
    public function scopePublished($q) { return $q; }
}
`
    )
    const site = env.addLocalSite()
    const schema = await env.executor.introspect({ serverId: site.serverId, siteId: site.id })
    const user = schema.models.find((m) => m.name === 'User')
    expect(user?.table).toBe('users')
    expect(user?.columns.map((c) => c.name)).toContain('email')
    const post = schema.models.find((m) => m.name === 'VonkTestPost')
    expect(post?.relations).toEqual([{ name: 'author', type: 'belongsTo', related: 'User' }])
    expect(post?.scopes).toEqual(['published'])
    expect(post?.columns).toEqual([]) // tabel bestaat niet: leeg, geen crash
    expect(schema.laravel).toMatch(/^\d+\./)
  })

  it('dwingt rollback af als het beleid dat zegt', async () => {
    const site = env.addLocalSite({ name: 'streng', rollback: 'enforce' })
    const t = { serverId: site.serverId, siteId: site.id }
    const before = (await env.executor.tinker(t, 'User::count()')).json as number
    const r = await env.executor.tinker(t, "User::forceCreate(['name' => 'x', 'email' => uniqid().'@x.nl', 'password' => 'x']); User::count()", {
      rollback: false
    })
    expect(r.rolledBack).toBe(true)
    expect(r.json).toBe(before + 1)
    expect((await env.executor.tinker(t, 'User::count()')).json).toBe(before)
  })

  it('leest logs stuksgewijs en volgt nieuwe regels', async () => {
    mkdirSync(logDir, { recursive: true })
    writeFileSync(logFile, '[2026-01-01 10:00:00] local.ERROR: eerste\n#0 trace\n')
    const site = env.addLocalSite()
    const t = { serverId: site.serverId, siteId: site.id }
    expect((await env.executor.logFiles(t)).map((f) => f.name)).toContain('vonk-test.log')
    const first = await env.executor.readLog(t, 'vonk-test.log', -1)
    expect(first).toMatchObject({ start: 0, reset: true })
    expect(first.data).toContain('eerste')
    appendFileSync(logFile, '[2026-01-01 10:00:01] local.INFO: tweede\nhalve regel')
    const next = await env.executor.readLog(t, 'vonk-test.log', first.next)
    expect(next.reset).toBe(false)
    expect(next.data).toBe('[2026-01-01 10:00:01] local.INFO: tweede\n')
    await expect(env.executor.readLog(t, '../.env', 0)).rejects.toThrow(/Ongeldige/)
  })
})
