import { describe, expect, it } from 'vitest'
import { looksLikeShell } from '../src/shared/params'

describe('looksLikeShell', () => {
  it('herkent shell-commando’s', () => {
    expect(looksLikeShell('php artisan about')).toBe(true)
    expect(looksLikeShell('# schijfruimte\ndf -h')).toBe(true)
    expect(looksLikeShell('uptime')).toBe(true)
  })

  it('laat PHP-code met rust', () => {
    expect(looksLikeShell('User::first();')).toBe(false)
    expect(looksLikeShell("// over\nArtisan::call('about');")).toBe(false)
    expect(looksLikeShell('$cd = 1;')).toBe(false)
    expect(looksLikeShell('')).toBe(false)
  })
})
