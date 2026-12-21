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
    expect(() => applyParams('{{naam}}', 'shell', {})).toThrow(/is missing/)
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
    await expect(env.executor.readLog(t, '../.env', 0)).rejects.toThrow(/Invalid file name/)
  })
})

describe('artisan (gedeeld)', async () => {
  const { parseArtisanList, isReadOnlyArtisan, artisanSynopsis, artisanSuggestions } = await import('../src/shared/artisan')
  const sample = `Warning: iets\n${JSON.stringify({
    commands: [
      { name: 'migrate', description: 'Run migrations', definition: { arguments: {}, options: { force: { name: '--force', shortcut: '-f', accept_value: false, description: 'Force' }, database: { name: 'database', shortcut: '', accept_value: true, description: 'DB' }, help: { name: '--help', shortcut: '-h', accept_value: false, description: '' } } } },
      { name: 'migrate:status', description: 'Show status', definition: { arguments: {}, options: {} } },
      { name: 'make:model', description: 'Create model', definition: { arguments: { name: { name: 'name', is_required: true, is_array: false, description: 'Naam' } }, options: {} } },
      { name: 'secret', description: '', hidden: true, definition: {} }
    ]
  })}`

  it('parseert artisan list en laat globale opties en verborgen commando’s weg', () => {
    const list = parseArtisanList(sample)
    expect(list.map((c) => c.name)).toEqual(['make:model', 'migrate', 'migrate:status'])
    expect(list[1].options.map((o) => o.name)).toEqual(['force', 'database'])
    expect(list[1].options[0].shortcut).toBe('f')
    expect(artisanSynopsis(list[0])).toBe('make:model <name>')
  })

  it('stelt commando’s en opties voor', () => {
    const list = parseArtisanList(sample)
    expect(artisanSuggestions('mig', list).map((s) => s.value)).toEqual(['migrate', 'migrate:status'])
    expect(artisanSuggestions('m:s', list).map((s) => s.value)).toEqual(['migrate:status'])
    expect(artisanSuggestions('migrate --d', list)).toMatchObject([{ value: '--database=', replaceFrom: 8 }])
    expect(artisanSuggestions('migrate --force --', list).map((s) => s.value)).toEqual(['--database='])
  })

  it('herkent read-only commando’s', () => {
    expect(isReadOnlyArtisan('migrate:status --database=x')).toBe(true)
    expect(isReadOnlyArtisan('php artisan route:list')).toBe(true)
    expect(isReadOnlyArtisan('migrate')).toBe(false)
  })
})

describe.skipIf(!LARAVEL_PATH)('artisan op een echte Laravel-app', () => {
  const env = makeEnv()
  const cmdFile = join(LARAVEL_PATH, 'app', 'Console', 'Commands', 'VonkSleep.php')
  afterAll(() => {
    rmSync(cmdFile, { force: true })
    env.pool.closeAll()
  })

  it('haalt de commandolijst op', async () => {
    const site = env.addLocalSite()
    const list = await env.executor.artisanList({ serverId: site.serverId, siteId: site.id })
    expect(list.some((c) => c.name === 'migrate:status')).toBe(true)
  })

  it('streamt uitvoer met kleuren en kan een lopend commando afbreken', async () => {
    mkdirSync(join(LARAVEL_PATH, 'app', 'Console', 'Commands'), { recursive: true })
    writeFileSync(
      cmdFile,
      `<?php
namespace App\\Console\\Commands;
use Illuminate\\Console\\Command;
class VonkSleep extends Command {
    protected $signature = 'vonk:sleep';
    public function handle() { $this->info('gestart'); sleep(30); }
}
`
    )
    const site = env.addLocalSite()
    const target = { serverId: site.serverId, siteId: site.id }
    const chunks: string[] = []
    const ctrl = new AbortController()
    const started = Date.now()
    const result = await env.executor.artisan(target, 'vonk:sleep', {
      ansi: true,
      signal: ctrl.signal,
      onData: (c) => {
        chunks.push(c)
        if (c.includes('gestart')) ctrl.abort()
      }
    })
    expect(chunks.join('')).toContain('\x1b[32mgestart')
    expect(result.exitCode).toBeNull()
    expect(Date.now() - started).toBeLessThan(10_000)
  }, 20_000)
})
