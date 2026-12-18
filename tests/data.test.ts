import { describe, expect, it } from 'vitest'
import { compare, compareCells, flatten, toTable } from '../src/renderer/src/data'

describe('tabelweergave', () => {
  it('maakt kolommen uit een lijst van objecten', () => {
    const t = toTable([{ id: 1, name: 'a' }, { id: 2, email: 'b' }])!
    expect(t.columns).toEqual(['id', 'name', 'email'])
    expect(t.rows).toEqual([[1, 'a', undefined], [2, undefined, 'b']])
    expect(t.shape).toBe('list')
  })
  it('herkent paginators, losse waarden en één record', () => {
    expect(toTable({ current_page: 1, data: [{ id: 1 }] })?.rows).toEqual([[1]])
    expect(toTable([3, 'x'])?.shape).toBe('scalars')
    expect(toTable({ id: 1, name: 'x' })?.shape).toBe('record')
    expect(toTable([])).toBeNull()
    expect(toTable(5)).toBeNull()
  })
  it('sorteert getallen numeriek en null achteraan', () => {
    expect([10, null, 2, 'b', 'a10', 'a9'].sort(compareCells)).toEqual([2, 10, 'a9', 'a10', 'b', null])
  })
})

describe('vergelijken', () => {
  it('vlakt geneste waarden af', () => {
    expect([...flatten({ a: { b: 1 }, c: [true] })]).toEqual([['a.b', '1'], ['c[0]', 'true']])
    expect([...flatten('tekst')]).toEqual([['(waarde)', 'tekst']])
  })
  it('vindt verschillen en ontbrekende velden', () => {
    const c = compare([{ debug: false, url: 'a' }, { debug: true, url: 'a' }, { url: 'a', extra: 1 }])
    expect([...c.differing]).toEqual(['debug', 'extra'])
    expect(c.values.get('debug')).toEqual(['false', 'true', undefined])
  })
})
