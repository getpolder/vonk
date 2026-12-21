/** Artisan: gedeelde types en hulpfuncties voor main, renderer en MCP. */
import { t } from './i18n'

/** Laravel artisan-commando's die niets wijzigen en dus onder 'read' mogen. */
export const READ_ONLY_ARTISAN = [
  'about',
  'route:list',
  'migrate:status',
  'schedule:list',
  'queue:failed',
  'queue:monitor',
  'config:show',
  'model:show',
  'db:show',
  'db:table',
  'db:monitor',
  'event:list',
  'channel:list',
  'env',
  'list',
  'inspire',
  'horizon:status',
  'pulse:check'
]

export interface ArtisanArgument {
  name: string
  required: boolean
  array: boolean
  description: string
}

export interface ArtisanOption {
  name: string
  shortcut: string
  acceptValue: boolean
  description: string
}

export interface ArtisanCommand {
  name: string
  description: string
  arguments: ArtisanArgument[]
  options: ArtisanOption[]
}

/** Opties die elk commando heeft; niet nuttig om steeds te tonen. */
const GLOBAL_OPTIONS = new Set(['help', 'silent', 'quiet', 'verbose', 'version', 'ansi', 'no-ansi', 'no-interaction', 'env'])

/** Parseert `php artisan list --format=json` (met eventuele ruis vóór de JSON). */
export function parseArtisanList(stdout: string): ArtisanCommand[] {
  const start = stdout.indexOf('{')
  if (start === -1) throw new Error(t('No valid output from artisan list'))
  const json = JSON.parse(stdout.slice(start)) as {
    commands?: {
      name: string
      description?: string
      hidden?: boolean
      definition?: {
        arguments?: Record<string, { name: string; is_required: boolean; is_array: boolean; description: string }>
        options?: Record<string, { name: string; shortcut: string; accept_value: boolean; description: string }>
      }
    }[]
  }
  return (json.commands ?? [])
    .filter((c) => !c.hidden && c.name !== '_complete' && c.name !== 'completion')
    .map((c) => ({
      name: c.name,
      description: c.description ?? '',
      arguments: Object.values(c.definition?.arguments ?? {})
        .filter((a) => a.name !== 'command')
        .map((a) => ({ name: a.name, required: a.is_required, array: a.is_array, description: a.description })),
      // Laravel geeft namen als "--force" en shortcuts als "-f"; zonder streepjes opslaan.
      options: Object.values(c.definition?.options ?? {})
        .map((o) => ({
          name: o.name.replace(/^-+/, ''),
          shortcut: (o.shortcut ?? '').replace(/^-+/, ''),
          acceptValue: o.accept_value,
          description: o.description
        }))
        .filter((o) => !GLOBAL_OPTIONS.has(o.name))
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** De commandonaam uit een ingetypte regel: `migrate:status --database=x` → `migrate:status`. */
export function artisanName(args: string): string {
  return args.trim().replace(/^(php\s+)?artisan\s+/, '').split(/\s+/)[0] ?? ''
}

/** Wijzigt dit commando (mogelijk) iets? Alles wat niet expliciet read-only is, telt als schrijvend. */
export function isReadOnlyArtisan(args: string): boolean {
  return READ_ONLY_ARTISAN.includes(artisanName(args))
}

/** Commando's die data weggooien of terugdraaien: buiten lokale sites altijd bevestigen. */
export const DESTRUCTIVE_ARTISAN = ['migrate:fresh', 'migrate:refresh', 'migrate:reset', 'migrate:rollback', 'db:wipe', 'db:seed', 'cache:clear', 'queue:flush', 'queue:clear']

export function isDestructiveArtisan(args: string): boolean {
  return DESTRUCTIVE_ARTISAN.includes(artisanName(args))
}

/** Kort synopsis-regel: `migrate:fresh [--seed] [--force]` (max een paar opties). */
export function artisanSynopsis(c: ArtisanCommand, maxOptions = 4): string {
  const args = c.arguments.map((a) => (a.required ? `<${a.name}${a.array ? '…' : ''}>` : `[${a.name}${a.array ? '…' : ''}]`))
  const opts = c.options.slice(0, maxOptions).map((o) => `[--${o.name}${o.acceptValue ? '=' : ''}]`)
  if (c.options.length > maxOptions) opts.push('…')
  return [c.name, ...args, ...opts].join(' ')
}

/** Suggesties voor de invoer: commandonamen, of opties van het gekozen commando. */
export function artisanSuggestions(
  input: string,
  commands: ArtisanCommand[],
  limit = 12
): { kind: 'command' | 'option'; value: string; label: string; detail: string; replaceFrom: number }[] {
  const firstSpace = input.search(/\s/)
  if (firstSpace === -1) {
    const q = input.trim().toLowerCase()
    if (!q) return []
    const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q))
    // Ook "m:s" → migrate:status en losse delen ("status").
    const parts = q.split(':')
    const fuzzy = commands.filter(
      (c) =>
        !starts.includes(c) &&
        (c.name.toLowerCase().includes(q) ||
          (parts.length === 2 && c.name.includes(':') && c.name.split(':')[0].startsWith(parts[0]) && c.name.split(':')[1].startsWith(parts[1])))
    )
    return [...starts, ...fuzzy]
      .slice(0, limit)
      .map((c) => ({ kind: 'command' as const, value: c.name, label: c.name, detail: c.description, replaceFrom: 0 }))
  }
  const name = input.slice(0, firstSpace)
  const cmd = commands.find((c) => c.name === name)
  if (!cmd) return []
  const lastToken = input.match(/(\S*)$/)![1]
  if (!lastToken.startsWith('-')) return []
  const q = lastToken.replace(/^-+/, '').toLowerCase()
  const used = new Set([...input.matchAll(/--([\w-]+)/g)].map((m) => m[1]))
  return cmd.options
    .filter((o) => o.name.toLowerCase().startsWith(q) && (!used.has(o.name) || o.name === q))
    .slice(0, limit)
    .map((o) => ({
      kind: 'option' as const,
      value: `--${o.name}${o.acceptValue ? '=' : ''}`,
      label: `--${o.name}${o.acceptValue ? '=' : ''}`,
      detail: o.description,
      replaceFrom: input.length - lastToken.length
    }))
}
