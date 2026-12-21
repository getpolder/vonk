import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { _dictionary } from '../src/shared/i18n'
import { app } from '../src/shared/i18n/nl/app'
import { components } from '../src/shared/i18n/nl/components'
import { main } from '../src/shared/i18n/nl/main'
import { views } from '../src/shared/i18n/nl/views'
import { views2 } from '../src/shared/i18n/nl/views2'

const SRC = join(__dirname, '..', 'src')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : []
  })
}

// Een string-literal: '…', "…" of `…` zonder ${…}.
const LIT = String.raw`(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\`(?:[^\`\\$]|\\.|\$(?!\{))*\`)`
const T_CALL = new RegExp(String.raw`(?<![\w.$])t\(\s*(${LIT})\s*[,)]`, 'g')
const TN_CALL = new RegExp(String.raw`(?<![\w.$])tn\(\s*[^,]+?,\s*(${LIT})\s*,\s*(${LIT})\s*[,)]`, 'g')

function unquote(lit: string): string {
  return lit.slice(1, -1).replace(/\\(.)/g, (_m, c: string) => ({ n: '\n', t: '\t' })[c] ?? c)
}

/** Alle sleutels die in de code aan t()/tn() worden meegegeven, met hun vindplaats. */
function usedKeys(): Map<string, string> {
  const keys = new Map<string, string>()
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8')
    const where = (index: number) => `${relative(SRC, file)}:${text.slice(0, index).split('\n').length}`
    for (const m of text.matchAll(T_CALL)) if (!keys.has(unquote(m[1]))) keys.set(unquote(m[1]), where(m.index!))
    for (const m of text.matchAll(TN_CALL))
      for (const lit of [m[1], m[2]]) if (!keys.has(unquote(lit))) keys.set(unquote(lit), where(m.index!))
  }
  return keys
}

const placeholders = (s: string) => [...new Set([...s.matchAll(/(?<!\{)\{(\w+)\}(?!\})/g)].map((m) => m[1]))].sort()

describe('i18n', () => {
  const nl = _dictionary('nl')

  it('vindt t()-aanroepen in de code', () => {
    expect(usedKeys().size).toBeGreaterThan(0)
  })

  it('heeft een Nederlandse vertaling voor elke sleutel in de code', () => {
    const missing = [...usedKeys()].filter(([key]) => !(key in nl)).map(([key, where]) => `${where}  ${JSON.stringify(key)}`)
    expect(missing, `Ontbrekende nl-vertalingen (${missing.length}):\n${missing.join('\n')}`).toEqual([])
  })

  it('heeft geen lege vertalingen', () => {
    const empty = Object.entries(nl).filter(([, v]) => !v.trim()).map(([k]) => k)
    expect(empty, `Lege vertalingen:\n${empty.join('\n')}`).toEqual([])
  })

  it('gebruikt in sleutel en vertaling dezelfde placeholders', () => {
    const wrong = Object.entries(nl)
      .filter(([k, v]) => placeholders(k).join() !== placeholders(v).join())
      .map(([k, v]) => `${JSON.stringify(k)} → ${JSON.stringify(v)}`)
    expect(wrong, `Placeholders verschillen:\n${wrong.join('\n')}`).toEqual([])
  })

  it('vertaalt dezelfde sleutel in alle deelbestanden hetzelfde', () => {
    const parts = { main, app, components, views, views2 }
    const seen = new Map<string, { file: string; value: string }>()
    const conflicts: string[] = []
    for (const [file, dict] of Object.entries(parts))
      for (const [k, v] of Object.entries(dict)) {
        const prev = seen.get(k)
        if (prev && prev.value !== v) conflicts.push(`${JSON.stringify(k)}: ${prev.file} "${prev.value}" ≠ ${file} "${v}"`)
        else seen.set(k, { file, value: v })
      }
    expect(conflicts, `Tegenstrijdige vertalingen:\n${conflicts.join('\n')}`).toEqual([])
  })
})
