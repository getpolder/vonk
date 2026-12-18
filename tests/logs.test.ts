import { describe, expect, it } from 'vitest'
import { atLeast, parseLog, splitMessage } from '../src/renderer/src/logs'

describe('logs', () => {
  it('parset Laravel-regels met stacktrace en vervolg in een volgend stuk', () => {
    const entries = parseLog(
      '[2026-01-02 10:11:12] local.ERROR: Kapot {"exception":"[object] (RuntimeException(code: 0))"}\n' +
        '[stacktrace]\n#0 /app/x.php(12): foo()\n' +
        '[2026-01-02 10:11:13] production.INFO: Hallo\n'
    )
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({ level: 'error', env: 'local', time: '2026-01-02 10:11:12' })
    expect(entries[0].detail).toBe('[stacktrace]\n#0 /app/x.php(12): foo()')
    expect(splitMessage(entries[0].message).text).toBe('Kapot')
    parseLog('#1 {main}\n[2026-01-02T10:11:14.123456+01:00] local.WARNING: Let op\n', entries)
    expect(entries[1].detail).toBe('#1 {main}')
    expect(entries[2]).toMatchObject({ level: 'warning', message: 'Let op' })
  })

  it('filtert op minimaal niveau', () => {
    expect(atLeast('critical', 'error')).toBe(true)
    expect(atLeast('warning', 'error')).toBe(false)
    expect(atLeast('unknown', 'info')).toBe(false)
    expect(atLeast('unknown', 'all')).toBe(true)
  })
})
