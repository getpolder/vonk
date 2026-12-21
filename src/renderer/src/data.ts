/** Hulpfuncties om resultaten als tabel te tonen en sites te vergelijken. Puur, zonder React. */
import { locale, t } from '@shared/i18n'

export type Cell = unknown

export interface TableData {
  columns: string[]
  rows: Cell[][]
  /** Totaal aantal rijen vóór afkappen. */
  total: number
  /** 'list' = rijen van objecten, 'scalars' = lijst van waarden, 'record' = één object als veld/waarde. */
  shape: 'list' | 'scalars' | 'record'
}

const MAX_ROWS = 1000

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Maakt een tabel van JSON als dat zinvol is, anders null. */
export function toTable(json: unknown): TableData | null {
  // Laravel-paginator: { data: [...], current_page, ... }
  if (isPlainObject(json) && Array.isArray(json.data) && 'current_page' in json) json = json.data
  if (Array.isArray(json)) {
    if (!json.length) return null
    if (json.every(isPlainObject)) {
      const columns: string[] = []
      const seen = new Set<string>()
      for (const row of json.slice(0, 200)) {
        for (const k of Object.keys(row)) {
          if (!seen.has(k)) {
            seen.add(k)
            columns.push(k)
          }
        }
      }
      return {
        columns,
        rows: json.slice(0, MAX_ROWS).map((row) => columns.map((c) => row[c])),
        total: json.length,
        shape: 'list'
      }
    }
    if (json.every((v) => !isPlainObject(v) && !Array.isArray(v))) {
      return { columns: ['#', t('value')], rows: json.slice(0, MAX_ROWS).map((v, i) => [i, v]), total: json.length, shape: 'scalars' }
    }
    return null
  }
  if (isPlainObject(json)) {
    const entries = Object.entries(json)
    if (!entries.length) return null
    return { columns: [t('field'), t('value')], rows: entries.slice(0, MAX_ROWS).map(([k, v]) => [k, v]), total: entries.length, shape: 'record' }
  }
  return null
}

export function formatCell(v: Cell): string {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  const s = JSON.stringify(v)
  return s.length > 120 ? `${s.slice(0, 117)}…` : s
}

export function compareCells(a: Cell, b: Cell): number {
  if (a === b) return 0
  if (a === null || a === undefined) return 1
  if (b === null || b === undefined) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return formatCell(a).localeCompare(formatCell(b), locale(), { numeric: true, sensitivity: 'base' })
}

/** Vlakt een waarde af tot pad → string, voor vergelijken. */
export function flatten(value: unknown, max = 3000): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (v: unknown, path: string, depth: number) => {
    if (out.size >= max) return
    if (depth < 8 && Array.isArray(v) && v.length) {
      v.forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1))
    } else if (depth < 8 && isPlainObject(v) && Object.keys(v).length) {
      for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, depth + 1)
    } else {
      out.set(path || t('(value)'), v === undefined ? 'undefined' : typeof v === 'string' ? v : JSON.stringify(v))
    }
  }
  walk(value, '', 0)
  return out
}

export interface Comparison {
  keys: string[]
  /** Per sleutel de waarde per site (undefined = ontbreekt). */
  values: Map<string, (string | undefined)[]>
  differing: Set<string>
}

export function compare(values: unknown[]): Comparison {
  const flats = values.map((v) => flatten(v))
  const keys: string[] = []
  const seen = new Set<string>()
  for (const f of flats) for (const k of f.keys()) if (!seen.has(k)) (seen.add(k), keys.push(k))
  const map = new Map<string, (string | undefined)[]>()
  const differing = new Set<string>()
  for (const k of keys) {
    const row = flats.map((f) => f.get(k))
    map.set(k, row)
    if (row.some((x) => x !== row[0])) differing.add(k)
  }
  return { keys, values: map, differing }
}
