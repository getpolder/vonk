import { afterAll, describe, expect, it } from 'vitest'
import { LARAVEL_PATH, makeEnv } from './helpers'

const env = makeEnv()
const site = LARAVEL_PATH ? env.addLocalSite() : null
const target = site ? { serverId: site.serverId, siteId: site.id } : { serverId: 'local' }
const run = (code: string, opts = {}) => env.executor.tinker(target, code, opts)

afterAll(() => env.pool.closeAll())

describe.skipIf(!LARAVEL_PATH)('tinker runner (echte Laravel-app)', () => {
  it('vangt dump()-aanroepen los op, met regelnummers', async () => {
    const r = await run("<?php\n$a = [1, 2];\ndump($a);\n\n// commentaar\ndump('x');\n\n  count($a)")
    expect(r.error).toBeNull()
    expect(r.dumps?.map((d) => d.line)).toEqual([3, 6])
    expect(r.dumps?.[1].dump).toContain('"x"')
    expect(r.resultLine).toBe(8)
    expect(r.json).toBe(2)
    expect(r.returnIsDump).toBe(false)
    expect(r.env?.php).toMatch(/^\d+\.\d+/)
    expect(r.env?.laravel).toMatch(/^\d+\./)
  })

  it('toont dump() als laatste regel niet dubbel en behandelt dd() als resultaat', async () => {
    const a = await run("$x = 5;\ndump($x);")
    expect(a.returnIsDump).toBe(true)
    const b = await run("dump(1);\ndd(2);\n'nooit'")
    expect(b.ok).toBe(true)
    expect(b.error).toBeNull()
    expect(b.exited).toBe(true)
    expect(b.dumps?.map((d) => d.line)).toEqual([1, 2])
  })

  it('geeft de juiste regel bij fouten in de laatste expressie', async () => {
    const r = await run("$a = 1;\n\n\nthrow_if(true, new RuntimeException('boem'))")
    expect(r.error?.message).toBe('boem')
    expect(r.error?.line).toBe(4)
  })

  it('geeft de laatste expressie terug', async () => {
    const r = await run('$a = 20;\n$a + 22')
    expect(r.error).toBeNull()
    expect(r.json).toBe(42)
    expect(r.type).toBe('int')
  })

  it('werkt met een afsluitende puntkomma, use-statements en echo', async () => {
    const r = await run("use Illuminate\\Support\\Str;\necho 'hallo';\nStr::upper('vonk');")
    expect(r.json).toBe('VONK')
    expect(r.output).toContain('hallo')
  })

  it('negeert puntkomma’s in strings en closures', async () => {
    const r = await run("$f = function ($x) { $y = $x; return $y * 2; };\n$s = 'a;b';\n[$f(2), $s]")
    expect(r.json).toEqual([4, 'a;b'])
  })

  it('geeft null bij een control-structure als laatste statement', async () => {
    const r = await run('$t = 0; foreach ([1, 2, 3] as $i) { $t += $i; }')
    expect(r.ok).toBe(true)
    expect(r.json).toBeNull()
  })

  it('statement na een blok wordt teruggegeven', async () => {
    const r = await run('$t = 0; foreach ([1, 2, 3] as $i) { $t += $i; } $t')
    expect(r.json).toBe(6)
  })

  it('herkent de laatste expressie na try/finally, if/else en functies', async () => {
    expect((await run("try { $a = 1; } finally { $b = 2; }\n['a' => $a, 'b' => $b]")).json).toEqual({ a: 1, b: 2 })
    expect((await run('if (false) { $x = 1; } else { $x = 2; }\n$x * 10')).json).toBe(20)
    expect((await run('function vonkDubbel($n) { return $n * 2; }\nvonkDubbel(21)')).json).toBe(42)
    expect((await run('$i = 0; do { $i++; } while ($i < 3); $i')).json).toBe(3)
    expect((await run('$x = match (2) { 1 => "een", 2 => "twee" };\n$x')).json).toBe('twee')
    expect((await run('// alleen commentaar\n$y = 5;')).ok).toBe(true)
  })

  it('kent korte modelnamen en collecties', async () => {
    const r = await run("User::query()->count()")
    expect(r.error).toBeNull()
    expect(typeof r.json).toBe('number')
  })

  it('draait database-wijzigingen terug met rollback', async () => {
    const before = (await run('User::count()')).json as number
    const r = await run(
      "User::create(['name' => 'Vonk', 'email' => 'vonk'.uniqid().'@example.com', 'password' => 'x']); User::count()",
      { rollback: true, collectQueries: true }
    )
    expect(r.error).toBeNull()
    expect(r.json).toBe(before + 1)
    expect(r.rolledBack).toBe(true)
    expect(r.queries.some((q) => q.sql.startsWith('insert'))).toBe(true)
    expect((await run('User::count()')).json).toBe(before)
  })

  it('vangt exceptions', async () => {
    const r = await run("throw new RuntimeException('kapot');")
    expect(r.ok).toBe(false)
    expect(r.error?.class).toBe('RuntimeException')
    expect(r.error?.message).toBe('kapot')
  })

  it('vangt parse errors', async () => {
    const r = await run('$a = ;')
    expect(r.ok).toBe(false)
    expect(r.error?.class).toBe('ParseError')
  })

  it('geeft een dump voor objecten die niet naar JSON kunnen', async () => {
    const r = await run('new DateTimeImmutable("2026-01-01 12:00:00")')
    expect(r.type).toBe('DateTimeImmutable')
    expect(r.dump).toContain('2026-01-01')
  })

  it('meldt een duidelijke fout buiten een Laravel-project', async () => {
    const other = env.addLocalSite({ name: 'leeg', path: '/tmp' })
    const r = await env.executor.tinker({ serverId: 'local', siteId: other.id }, '1')
    expect(r.ok).toBe(false)
    expect(r.error?.message).toContain('Geen Laravel-project')
  })
})
