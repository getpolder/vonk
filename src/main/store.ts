import { DEFAULT_LANGUAGE, setLanguage, t } from '@shared/i18n'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ActivityEntry, AppData, Server, Site, Snippet } from '@shared/types'

/** Versleuteling van secrets; in Electron is dit safeStorage, in tests een fake. */
export interface Crypto {
  isAvailable(): boolean
  encrypt(plain: string): string
  decrypt(encoded: string): string
}

const DEFAULT_SNIPPETS: Omit<Snippet, 'id'>[] = [
  {
    name: 'Laravel about',
    kind: 'shell',
    body: 'php artisan about',
    description: 'Versions, drivers and cache status of the application.',
    mcpExposed: true
  },
  {
    name: 'Disk space & load',
    kind: 'shell',
    body: 'df -h / && echo && uptime && echo && free -m',
    description: 'Quick overview of server health.',
    mcpExposed: true
  },
  {
    name: 'Failed jobs',
    kind: 'tinker',
    body: "DB::table('failed_jobs')->latest('failed_at')->limit(10)->get(['id', 'queue', 'failed_at', 'exception'])\n    ->map(fn ($j) => [...(array) $j, 'exception' => str($j->exception)->before(\"\\n\")->limit(200)->toString()]);",
    description: 'The last 10 failed queue jobs.',
    mcpExposed: true
  },
  {
    name: 'Optimize clear',
    kind: 'shell',
    body: 'php artisan optimize:clear',
    description: 'Clear the config, route, view and event cache.',
    mcpExposed: false
  }
]

export function defaultData(): AppData {
  return {
    servers: [],
    sites: [],
    snippets: DEFAULT_SNIPPETS.map((s) => ({ ...s, id: randomUUID() })),
    settings: {
      theme: 'system',
      language: DEFAULT_LANGUAGE,
      mcp: { enabled: true, port: 7811, token: randomBytes(24).toString('base64url') },
      execTimeoutSec: 120
    }
  }
}

const MAX_ACTIVITY = 500

/**
 * Eenvoudige JSON-opslag in de userData-map. Secrets staan los, versleuteld.
 */
export class Store {
  private data: AppData
  private secrets: Record<string, string>
  private activity: ActivityEntry[]
  private listeners = new Set<() => void>()

  constructor(
    private dir: string,
    private crypto: Crypto
  ) {
    mkdirSync(dir, { recursive: true })
    this.data = this.readJson<AppData>('data.json') ?? defaultData()
    this.data = { ...defaultData(), ...this.data, settings: { ...defaultData().settings, ...this.data.settings } }
    setLanguage(this.data.settings.language)
    this.secrets = this.readJson<Record<string, string>>('secrets.json') ?? {}
    this.activity = this.readJson<ActivityEntry[]>('activity.json') ?? []
    this.persist()
  }

  private readJson<T>(file: string): T | null {
    const path = join(this.dir, file)
    if (!existsSync(path)) return null
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as T
    } catch {
      return null
    }
  }

  private writeJson(file: string, value: unknown): void {
    const path = join(this.dir, file)
    const tmp = `${path}.tmp`
    writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 })
    renameSync(tmp, path)
  }

  private persist(): void {
    this.writeJson('data.json', this.data)
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private changed(): void {
    this.persist()
    for (const fn of this.listeners) fn()
  }

  get all(): AppData {
    return this.data
  }

  // --- servers ---
  getServer(id: string): Server | undefined {
    return this.data.servers.find((s) => s.id === id)
  }

  saveServer(input: Omit<Server, 'id'> & { id?: string }): Server {
    const existing = input.id ? this.getServer(input.id) : undefined
    const server: Server = { ...input, id: input.id ?? randomUUID() }
    if (existing) {
      // Fingerprint resetten als host/poort verandert.
      if (existing.host !== server.host || existing.port !== server.port) delete server.hostKeyFingerprint
      this.data.servers = this.data.servers.map((s) => (s.id === server.id ? server : s))
    } else {
      this.data.servers.push(server)
    }
    this.changed()
    return server
  }

  deleteServer(id: string): void {
    this.data.servers = this.data.servers.filter((s) => s.id !== id)
    this.data.sites = this.data.sites.filter((s) => s.serverId !== id)
    for (const key of Object.keys(this.secrets)) if (key.startsWith(`server:${id}:`)) delete this.secrets[key]
    this.writeJson('secrets.json', this.secrets)
    this.changed()
  }

  setHostKey(id: string, fingerprint: string | undefined): void {
    const server = this.getServer(id)
    if (!server) return
    server.hostKeyFingerprint = fingerprint
    this.changed()
  }

  // --- sites ---
  getSite(id: string): Site | undefined {
    return this.data.sites.find((s) => s.id === id)
  }

  saveSite(input: Omit<Site, 'id'> & { id?: string }): Site {
    const site: Site = { ...input, id: input.id ?? randomUUID() }
    if (this.getSite(site.id)) this.data.sites = this.data.sites.map((s) => (s.id === site.id ? site : s))
    else this.data.sites.push(site)
    this.changed()
    return site
  }

  deleteSite(id: string): void {
    this.data.sites = this.data.sites.filter((s) => s.id !== id)
    this.changed()
  }

  // --- snippets ---
  getSnippet(id: string): Snippet | undefined {
    return this.data.snippets.find((s) => s.id === id)
  }

  saveSnippet(input: Omit<Snippet, 'id'> & { id?: string }): Snippet {
    const snippet: Snippet = { ...input, id: input.id ?? randomUUID() }
    if (this.getSnippet(snippet.id))
      this.data.snippets = this.data.snippets.map((s) => (s.id === snippet.id ? snippet : s))
    else this.data.snippets.push(snippet)
    this.changed()
    return snippet
  }

  deleteSnippet(id: string): void {
    this.data.snippets = this.data.snippets.filter((s) => s.id !== id)
    this.changed()
  }

  // --- settings ---
  updateSettings(patch: Partial<AppData['settings']>): void {
    this.data.settings = { ...this.data.settings, ...patch, mcp: { ...this.data.settings.mcp, ...patch.mcp } }
    setLanguage(this.data.settings.language)
    this.changed()
  }

  // --- secrets ---
  hasSecret(key: string): boolean {
    return key in this.secrets
  }

  getSecret(key: string): string | undefined {
    const value = this.secrets[key]
    return value === undefined ? undefined : this.crypto.decrypt(value)
  }

  setSecret(key: string, value: string | null): void {
    if (value === null || value === '') {
      delete this.secrets[key]
    } else {
      if (!this.crypto.isAvailable())
        throw new Error(t('Secure storage (keychain) is not available on this system. Use an SSH key or SSH agent.'))
      this.secrets[key] = this.crypto.encrypt(value)
    }
    this.writeJson('secrets.json', this.secrets)
  }

  // --- activiteit ---
  get activityLog(): ActivityEntry[] {
    return this.activity
  }

  addActivity(entry: Omit<ActivityEntry, 'id' | 'at'>): ActivityEntry {
    const full: ActivityEntry = { ...entry, id: randomUUID(), at: new Date().toISOString() }
    this.activity.unshift(full)
    if (this.activity.length > MAX_ACTIVITY) this.activity.length = MAX_ACTIVITY
    this.writeJson('activity.json', this.activity)
    for (const fn of this.listeners) fn()
    return full
  }
}
