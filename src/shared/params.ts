/**
 * Parameters in scripts: {{naam}}, {{naam:int}}, {{naam=standaard}}, {{naam:int=10}}.
 * Waarden worden altijd veilig ingevoegd: als gequote string (shell of PHP) of als geheel getal.
 */
import { t } from './i18n'
import type { SnippetKind } from './types'

export type ParamType = 'string' | 'int'

export interface ScriptParam {
  name: string
  type: ParamType
  default?: string
}

const PATTERN = /\{\{\s*([A-Za-z_][\w]*)\s*(?::\s*(int|string)\s*)?(?:=([^}]*))?\}\}/g

export function parseParams(body: string): ScriptParam[] {
  const seen = new Map<string, ScriptParam>()
  for (const m of body.matchAll(PATTERN)) {
    const [, name, type, def] = m
    const existing = seen.get(name)
    if (existing) {
      if (type && existing.type === 'string') existing.type = type as ParamType
      if (def !== undefined && existing.default === undefined) existing.default = def.trim()
      continue
    }
    seen.set(name, { name, type: (type as ParamType) ?? 'string', default: def?.trim() })
  }
  return [...seen.values()]
}

function quoteShell(v: string): string {
  return `'${v.replace(/'/g, `'\\''`)}'`
}

function quotePhp(v: string): string {
  return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

export class ParamError extends Error {}

/** Vult de parameters in. Gooit ParamError bij ontbrekende of ongeldige waarden. */
export function applyParams(body: string, kind: SnippetKind, values: Record<string, unknown>): string {
  const params = new Map(parseParams(body).map((p) => [p.name, p]))
  const resolved = new Map<string, string>()
  for (const p of params.values()) {
    const given = values[p.name]
    const raw = given === undefined || given === null || given === '' ? p.default : String(given)
    if (raw === undefined) throw new ParamError(t('Parameter "{name}" is missing.', { name: p.name }))
    if (p.type === 'int') {
      if (!/^-?\d+$/.test(raw.trim())) throw new ParamError(t('Parameter "{name}" must be a whole number.', { name: p.name }))
      resolved.set(p.name, String(parseInt(raw.trim(), 10)))
    } else {
      resolved.set(p.name, kind === 'shell' ? quoteShell(raw) : quotePhp(raw))
    }
  }
  return body.replace(PATTERN, (_m, name: string) => resolved.get(name) ?? '')
}

/** Eerste regel met inhoud begint met een typisch shell-commando, iets dat als PHP nooit geldig is. */
export function looksLikeShell(body: string): boolean {
  const first = body.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#') && !l.startsWith('//'))
  return !!first && /^(php\s+artisan|composer|sudo|cd|ls|df|du|git|npm|cat|tail|grep|free|uptime)(\s|$)/.test(first)
}
