import { t, type Language } from './i18n'
/**
 * Gedeelde types tussen main, preload en renderer.
 */

/** Hoeveel een MCP-agent mag op een server of site. */
export type McpAccess = 'off' | 'read' | 'confirm' | 'full'

/** Getters, zodat de tekst bij elk gebruik in de huidige taal komt. */
export const MCP_ACCESS_LABELS: Record<McpAccess, string> = {
  get off() {
    return t('Off — invisible to agents')
  },
  get read() {
    return t('Read only — info, logs, SELECT queries')
  },
  get confirm() {
    return t('Confirm — run after your approval')
  },
  get full() {
    return t('Full — run without asking')
  }
}

export type SshAuth =
  | { type: 'agent' }
  | { type: 'key'; keyPath: string }
  | { type: 'password' }

export interface Server {
  id: string
  name: string
  host: string
  port: number
  username: string
  auth: SshAuth
  /** Vrije groepsnaam, bv. klant of omgeving. */
  group?: string
  /** Optionele jump host (id van een andere server). */
  jumpServerId?: string
  mcpAccess: McpAccess
  /** Opgeslagen host key fingerprint (SHA256, base64) – trust on first use. */
  hostKeyFingerprint?: string
  notes?: string
}

/** Een Laravel-project op een server (of lokaal als serverId === LOCAL_SERVER_ID). */
export interface Site {
  id: string
  serverId: string
  name: string
  /** Absoluut pad naar de projectroot (map met artisan). */
  path: string
  phpBinary: string
  environment: 'production' | 'staging' | 'development' | 'local'
  mcpAccess: McpAccess
  /** Rollback-beleid voor tinker. Niet gezet = 'default' op productie, anders 'off'. */
  rollback?: RollbackPolicy
  notes?: string
}

/**
 * off: rollback staat standaard uit.
 * default: rollback staat standaard aan; uitzetten vraagt bevestiging.
 * enforce: tinker draait altijd met rollback, ook voor agents (alleen-lezen voor de database).
 */
export type RollbackPolicy = 'off' | 'default' | 'enforce'

export function rollbackPolicy(site: Pick<Site, 'environment' | 'rollback'>): RollbackPolicy {
  return site.rollback ?? (site.environment === 'production' ? 'default' : 'off')
}

export const LOCAL_SERVER_ID = 'local'

export type SnippetKind = 'shell' | 'tinker'

/** Wat Vonk van een Laravel-project weet voor autocomplete. */
export interface SiteSchema {
  models: SchemaModel[]
  laravel: string | null
  php: string
  fetchedAt: number
}

export interface SchemaModel {
  name: string
  class: string
  table: string | null
  columns: { name: string; type: string; nullable: boolean }[]
  relations: { name: string; type: string; related: string | null }[]
  scopes: string[]
  error?: string
}

export interface LogFile {
  name: string
  size: number
}

export interface LogChunk {
  /** Bestandsgrootte in bytes. */
  size: number
  /** Byte-offset waar `data` begint. */
  start: number
  /** Offset voor de volgende aanvraag. */
  next: number
  data: string
  /** Het bestand is kleiner geworden (rotatie) of dit is de eerste aanvraag. */
  reset: boolean
}

export interface Snippet {
  id: string
  name: string
  kind: SnippetKind
  body: string
  description?: string
  /** Map in de scriptbibliotheek, bv. "Deploy" of "Klant X". */
  group?: string
  /** Mag een agent dit snippet via MCP uitvoeren? */
  mcpExposed: boolean
}

export type ThemePreference = 'system' | 'light' | 'dark'

export interface Settings {
  theme: ThemePreference
  /** Interface language; English by default. */
  language: Language
  mcp: {
    enabled: boolean
    port: number
    token: string
  }
  /** Standaard timeout in seconden voor uitvoeringen. */
  execTimeoutSec: number
}

export interface AppData {
  servers: Server[]
  sites: Site[]
  snippets: Snippet[]
  settings: Settings
}

/** Doel van een uitvoering: server (shell) of site (shell met cwd, of tinker). */
export interface Target {
  serverId: string
  siteId?: string
}

export interface ExecResult {
  stdout: string
  stderr: string
  exitCode: number | null
  durationMs: number
}

export interface TinkerQuery {
  sql: string
  bindings: unknown[]
  timeMs: number
  connection: string
}

export interface TinkerDump {
  line: number | null
  dump: string
  type: string
}

export interface TinkerResult {
  ok: boolean
  /** Alles wat met echo/print/dump is uitgevoerd. */
  output: string
  /** Leesbare dump van de returnwaarde (Symfony VarDumper of var_export). */
  dump: string | null
  /** JSON-representatie van de returnwaarde als die te serialiseren is. */
  json: unknown
  type: string | null
  error: { class: string; message: string; file: string; line: number; trace: string } | null
  queries: TinkerQuery[]
  durationMs: number
  memoryPeakMb: number
  rolledBack: boolean
  /** Losse dump()-aanroepen, met de regel in de editor. */
  dumps?: TinkerDump[]
  /** Regel van de laatste expressie (de returnwaarde). */
  resultLine?: number | null
  /** De returnwaarde is dezelfde als de laatste dump (bv. `dump($x);` als laatste regel). */
  returnIsDump?: boolean
  /** Script stopte met dd()/exit nadat er gedumpt was. */
  exited?: boolean
  env?: { php: string; laravel: string | null } | null
  /** Ruwe output wanneer het resultaat niet geparsed kon worden. */
  raw?: { stdout: string; stderr: string; exitCode: number | null }
}

export interface TinkerOptions {
  /** Draai alles in een DB-transactie en rol die terug. */
  rollback?: boolean
  /** Log queries die tijdens de uitvoering draaien. */
  collectQueries?: boolean
}

export interface RunOutcome<T> {
  target: Target
  label: string
  ok: boolean
  result?: T
  error?: string
}

export type ActivitySource = 'app' | 'mcp'

export interface ActivityEntry {
  id: string
  at: string
  source: ActivitySource
  /** MCP-client naam indien bekend. */
  client?: string
  action: string
  targetLabel: string
  detail: string
  status: 'ok' | 'error' | 'denied'
  summary?: string
}

export interface ApprovalRequest {
  id: string
  client: string
  action: string
  targetLabel: string
  environment?: string
  body: string
  language: 'php' | 'shell' | 'text'
}

export interface SshConfigHost {
  alias: string
  host: string
  port: number
  username?: string
  identityFile?: string
}

export interface McpStatus {
  running: boolean
  url: string | null
  error: string | null
}
