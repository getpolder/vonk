/**
 * Autocomplete voor tinker-code op basis van het schema van de gekozen site
 * (modellen, kolommen, relaties en scopes). Werkt met eenvoudige heuristieken
 * op de tekst vóór de cursor: genoeg voor de gangbare Eloquent-ketens.
 */
import type * as Monaco from 'monaco-editor/editor/editor.api'
import { t } from '@shared/i18n'
import type { SchemaModel, SiteSchema } from '@shared/types'

let active: SiteSchema | null = null

/** Het schema van de site waar de actieve tab op staat. */
export function setActiveSchema(schema: SiteSchema | null): void {
  active = schema
}

type Kind = 'builder' | 'instance' | 'collection' | 'unknown'
interface Resolved {
  model: SchemaModel | null
  kind: Kind
}

const TO_INSTANCE = new Set([
  'find', 'findOrFail', 'first', 'firstOrFail', 'firstWhere', 'sole', 'create', 'forceCreate', 'firstOrCreate',
  'firstOrNew', 'updateOrCreate', 'make', 'findOr', 'firstOr', 'fresh', 'replicate', 'refresh'
])
const TO_COLLECTION = new Set(['get', 'all', 'findMany', 'cursor', 'lazy'])
const MANY = new Set(['hasMany', 'belongsToMany', 'morphMany', 'morphToMany', 'morphedByMany', 'hasManyThrough'])

/** Methoden waarvan het (eerste) stringargument een kolomnaam is. */
const COLUMN_METHODS = new Set([
  'where', 'orWhere', 'whereNot', 'orWhereNot', 'whereIn', 'whereNotIn', 'orWhereIn', 'whereNull', 'whereNotNull',
  'orWhereNull', 'whereBetween', 'whereNotBetween', 'whereDate', 'whereMonth', 'whereDay', 'whereYear', 'whereTime',
  'whereColumn', 'whereLike', 'orderBy', 'orderByDesc', 'latest', 'oldest', 'groupBy', 'pluck', 'value', 'select',
  'addSelect', 'increment', 'decrement', 'sum', 'avg', 'max', 'min', 'firstWhere', 'only', 'except', 'sortBy',
  'sortByDesc', 'keyBy', 'unique', 'having', 'distinct', 'getAttribute', 'isDirty', 'wasChanged', 'getOriginal'
])
const RELATION_METHODS = new Set(['with', 'load', 'loadMissing', 'has', 'whereHas', 'doesntHave', 'whereDoesntHave', 'withCount', 'orWhereHas', 'without', 'loadCount', 'withExists', 'withSum', 'withMax', 'withMin', 'withAvg'])

const BUILDER_METHODS: [string, string][] = [
  ['where', 'where(column, value)'], ['orWhere', ''], ['whereIn', ''], ['whereNotIn', ''], ['whereNull', ''],
  ['whereNotNull', ''], ['whereBetween', ''], ['whereDate', ''], ['whereHas', 'relation'], ['whereRelation', ''],
  ['with', 'eager load relations'], ['withCount', ''], ['has', ''], ['orderBy', ''], ['orderByDesc', ''],
  ['latest', ''], ['oldest', ''], ['limit', ''], ['take', ''], ['skip', ''], ['select', ''], ['groupBy', ''],
  ['get', '→ collection'], ['first', '→ model'], ['firstOrFail', '→ model'], ['find', '→ model'],
  ['findOrFail', '→ model'], ['sole', '→ model'], ['firstWhere', '→ model'], ['pluck', ''], ['value', ''],
  ['count', ''], ['exists', ''], ['doesntExist', ''], ['sum', ''], ['avg', ''], ['max', ''], ['min', ''],
  ['paginate', ''], ['chunk', ''], ['each', ''], ['lazy', ''], ['cursor', ''], ['update', ''], ['delete', ''],
  ['increment', ''], ['decrement', ''], ['toSql', ''], ['toRawSql', ''], ['dd', ''], ['dump', ''], ['explain', ''],
  ['withTrashed', ''], ['onlyTrashed', '']
]
const STATIC_METHODS: [string, string][] = [
  ['query', '→ builder'], ['all', '→ collection'], ['create', '→ model'], ['forceCreate', '→ model'],
  ['firstOrCreate', '→ model'], ['updateOrCreate', '→ model'], ['make', '→ model'], ['factory', '']
]
const INSTANCE_METHODS: [string, string][] = [
  ['save', ''], ['update', ''], ['delete', ''], ['forceDelete', ''], ['fresh', ''], ['refresh', ''], ['load', ''],
  ['loadMissing', ''], ['loadCount', ''], ['toArray', ''], ['toJson', ''], ['getAttributes', ''], ['getChanges', ''],
  ['getDirty', ''], ['isDirty', ''], ['wasChanged', ''], ['replicate', ''], ['touch', ''], ['only', ''],
  ['makeHidden', ''], ['makeVisible', ''], ['getKey', ''], ['exists', 'property']
]
const COLLECTION_METHODS: [string, string][] = [
  ['count', ''], ['first', '→ model'], ['last', '→ model'], ['pluck', ''], ['map', ''], ['filter', ''], ['each', ''],
  ['keyBy', ''], ['groupBy', ''], ['sortBy', ''], ['sortByDesc', ''], ['where', ''], ['firstWhere', '→ model'],
  ['sum', ''], ['avg', ''], ['max', ''], ['min', ''], ['unique', ''], ['values', ''], ['keys', ''], ['toArray', ''],
  ['toJson', ''], ['isEmpty', ''], ['isNotEmpty', ''], ['load', ''], ['modelKeys', ''], ['chunk', ''], ['take', '']
]

function findModel(name: string | undefined): SchemaModel | null {
  if (!name || !active) return null
  const short = name.split('\\').pop()
  return active.models.find((m) => m.name === short) ?? null
}

function relatedOf(model: SchemaModel | null, rel: string) {
  return model?.relations.find((r) => r.name === rel) ?? null
}

/** Vervangt strings door '' en (geneste) argumenten door (). */
function simplify(expr: string): string {
  let s = expr.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''")
  // Binnenste haakjes eerst vervangen door een markering, zodat de buitenste daarna ook passen.
  for (let i = 0; i < 30; i++) {
    const next = s.replace(/\([^()]*\)/g, '\u0001').replace(/\[[^[\]]*\]/g, '\u0002')
    if (next === s) break
    s = next
  }
  return s.replace(/\u0001/g, '()').replace(/\u0002/g, '[]')
}

/** De expressie vóór de cursor binnen de huidige statement. */
function currentExpression(before: string): string {
  let depth = 0
  for (let i = before.length - 1; i >= 0; i--) {
    const c = before[i]
    if (c === ')' || c === ']') depth++
    else if (c === '(' || c === '[') {
      if (depth === 0) return before.slice(i + 1)
      depth--
    } else if (depth === 0 && (c === ';' || c === '{' || c === '}' || c === ',' || c === '\n')) {
      // Een ketting mag over meerdere regels lopen: alleen stoppen als de volgende regel niet met -> begint.
      if (c === '\n' && /^\s*(->|$)/.test(before.slice(i + 1))) continue
      return before.slice(i + 1)
    } else if (depth === 0 && c === '=' && before[i + 1] !== '>' && before[i - 1] !== '=' && before[i - 1] !== '!') {
      return before.slice(i + 1)
    }
  }
  return before
}

function resolveChain(expr: string, fullText: string, depth = 0): Resolved {
  const s = simplify(expr).trim()
  const base = s.match(/^(\\?[A-Z][\w\\]*)\s*::\s*(.*)$/s)
  let state: Resolved
  let rest: string
  if (base) {
    const model = findModel(base[1])
    if (!model) return { model: null, kind: 'unknown' }
    state = { model, kind: 'builder' }
    rest = '->' + base[2]
  } else {
    const v = s.match(/^\$(\w+)(.*)$/s)
    if (!v || depth > 3) return { model: null, kind: 'unknown' }
    const assigns = [...fullText.matchAll(new RegExp(`\\$${v[1]}\\s*=(?!=)\\s*([^;]+);`, 'g'))]
    const last = assigns.at(-1)
    if (!last) return { model: null, kind: 'unknown' }
    state = resolveChain(last[1], fullText, depth + 1)
    rest = v[2]
  }
  for (const m of rest.matchAll(/->\s*(\w+)\s*(\(\))?/g)) {
    const [, name, call] = m
    const model = state.model
    if (!model) return { model: null, kind: 'unknown' }
    if (state.kind === 'builder') {
      if (TO_INSTANCE.has(name)) state = { model, kind: 'instance' }
      else if (TO_COLLECTION.has(name)) state = { model, kind: 'collection' }
      else if (!call) state = { model: null, kind: 'unknown' }
      else if (['count', 'exists', 'sum', 'avg', 'max', 'min', 'pluck', 'value', 'update', 'delete'].includes(name))
        state = { model: null, kind: 'unknown' }
    } else if (state.kind === 'instance') {
      const rel = relatedOf(model, name)
      if (rel && call) state = { model: findModel(rel.related ?? undefined), kind: 'builder' }
      else if (rel) state = { model: findModel(rel.related ?? undefined), kind: MANY.has(rel.type) ? 'collection' : 'instance' }
      else if (call && ['fresh', 'refresh', 'load', 'loadMissing', 'replicate'].includes(name)) state = { model, kind: 'instance' }
      else state = { model: null, kind: 'unknown' }
    } else if (state.kind === 'collection') {
      if (['first', 'last', 'firstWhere', 'find'].includes(name)) state = { model, kind: 'instance' }
      else if (['filter', 'where', 'sortBy', 'sortByDesc', 'values', 'take', 'load', 'unique'].includes(name)) state = { model, kind: 'collection' }
      else state = { model: null, kind: 'unknown' }
    }
  }
  return state
}

function studly(column: string): string {
  return column.replace(/(^|_)([a-z0-9])/g, (_m, _u, c: string) => c.toUpperCase())
}

export function registerCompletion(monaco: typeof Monaco): void {
  const K = monaco.languages.CompletionItemKind
  monaco.languages.registerCompletionItemProvider('tinker', {
    triggerCharacters: [':', '>', "'", '"'],
    provideCompletionItems(model, position) {
      try {
        if (!active) return { suggestions: [] }
        const before = model.getValueInRange({ startLineNumber: 1, startColumn: 1, endLineNumber: position.lineNumber, endColumn: position.column })
        const full = model.getValue()
        const word = model.getWordUntilPosition(position)
        const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn }
        const item = (label: string, kind: Monaco.languages.CompletionItemKind, detail = '', sort = '1', insert?: string) => ({
          label, kind, detail, range, sortText: `${sort}${label}`, insertText: insert ?? label
        })

        // 1. In een string als argument: kolommen of relaties.
        const inString = before.match(/(\w+)\s*\(\s*(?:\[\s*)?(?:(?:'[^']*'|"[^"]*")\s*,\s*)*['"]([\w.]*)$/)
        if (inString) {
          const method = inString[1]
          const call = before.slice(0, before.length - inString[0].length)
          const target = resolveChain(currentExpression(call).replace(/->\s*$/, '').replace(/::\s*$/, ''), full)
          const m = target.model ?? (call.match(/([A-Z]\w*)\s*::\s*$/) ? findModel(call.match(/([A-Z]\w*)\s*::\s*$/)![1]) : null)
          if (!m) return { suggestions: [] }
          if (RELATION_METHODS.has(method))
            return { suggestions: m.relations.map((r) => item(r.name, K.Reference, `${r.type}${r.related ? ` → ${r.related}` : ''}`)) }
          if (COLUMN_METHODS.has(method))
            return { suggestions: m.columns.map((c) => item(c.name, K.Field, `${c.type}${c.nullable ? ' · nullable' : ''}`)) }
          return { suggestions: [] }
        }

        // 2. Na Model:: → statische en query-methoden, scopes.
        const stat = before.match(/(\\?[A-Z][\w\\]*)\s*::\s*(\w*)$/)
        if (stat) {
          const m = findModel(stat[1])
          if (!m) return { suggestions: [] }
          return {
            suggestions: [
              ...m.scopes.map((s) => item(s, K.Method, 'scope', '0')),
              ...STATIC_METHODS.map(([n, d]) => item(n, K.Method, d && t(d), '1')),
              ...BUILDER_METHODS.map(([n, d]) => item(n, K.Method, d && t(d), '2')),
              ...m.columns.map((c) => item(`where${studly(c.name)}`, K.Method, `where('${c.name}', …)`, '3'))
            ]
          }
        }

        // 3. Na -> → afhankelijk van wat er links staat.
        const arrow = before.match(/->\s*(\w*)$/)
        if (arrow) {
          const expr = currentExpression(before.slice(0, before.length - arrow[0].length))
          const r = resolveChain(expr, full)
          if (!r.model) return { suggestions: [] }
          const m = r.model
          if (r.kind === 'builder')
            return {
              suggestions: [
                ...m.scopes.map((s) => item(s, K.Method, 'scope', '0')),
                ...BUILDER_METHODS.map(([n, d]) => item(n, K.Method, d && t(d), '1')),
                ...m.columns.map((c) => item(`where${studly(c.name)}`, K.Method, `where('${c.name}', …)`, '2'))
              ]
            }
          if (r.kind === 'instance')
            return {
              suggestions: [
                ...m.columns.map((c) => item(c.name, K.Field, `${c.type}${c.nullable ? ' · nullable' : ''}`, '0')),
                ...m.relations.map((rel) => item(rel.name, K.Reference, `${rel.type}${rel.related ? ` → ${rel.related}` : ''}`, '1')),
                ...INSTANCE_METHODS.map(([n, d]) => item(n, K.Method, d && t(d), '2'))
              ]
            }
          if (r.kind === 'collection')
            return { suggestions: COLLECTION_METHODS.map(([n, d]) => item(n, K.Method, `${d && t(d)}${d ? ' ' : ''}${t('(collection of {model})', { model: m.name })}`)) }
          return { suggestions: [] }
        }

        // 4. Een woord met hoofdletter: modelnamen.
        if (/^[A-Z]/.test(word.word))
          return { suggestions: active.models.map((m) => item(m.name, K.Class, m.table ? t('table {name}', { name: m.table }) : m.class)) }
        return { suggestions: [] }
      } catch {
        return { suggestions: [] }
      }
    }
  })
}

/** Alleen voor tests. */
export const _internal = { resolveChain, currentExpression, simplify }
