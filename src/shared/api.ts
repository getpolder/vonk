import type { ArtisanCommand } from './artisan'
import type {
  ActivityEntry,
  AppData,
  ApprovalRequest,
  ExecResult,
  LogChunk,
  LogFile,
  McpStatus,
  RunOutcome,
  Server,
  Settings,
  Site,
  SiteSchema,
  Snippet,
  SshConfigHost,
  Target,
  TinkerOptions,
  TinkerResult
} from './types'

export interface ServerSecrets {
  /** undefined = ongewijzigd laten, '' = verwijderen */
  password?: string
  passphrase?: string
}

export interface StateSnapshot {
  data: AppData
  /** Per server: welke secrets zijn opgeslagen. */
  secrets: Record<string, { password: boolean; passphrase: boolean }>
  mcp: McpStatus
  secureStorage: boolean
  platform: string
}

export interface VonkApi {
  getState(): Promise<StateSnapshot>
  getActivity(): Promise<ActivityEntry[]>

  saveServer(server: Omit<Server, 'id'> & { id?: string }, secrets: ServerSecrets): Promise<Server>
  deleteServer(id: string): Promise<void>
  testServer(id: string): Promise<ExecResult>
  resetHostKey(id: string): Promise<void>
  importSshConfig(): Promise<SshConfigHost[]>
  openExternalSsh(id: string): Promise<void>
  sshCommand(id: string): Promise<string>

  saveSite(site: Omit<Site, 'id'> & { id?: string }): Promise<Site>
  deleteSite(id: string): Promise<void>
  detectSite(serverId: string, path: string, phpBinary: string): Promise<ExecResult>

  saveSnippet(snippet: Omit<Snippet, 'id'> & { id?: string }): Promise<Snippet>
  deleteSnippet(id: string): Promise<void>

  updateSettings(patch: Partial<Settings>): Promise<void>
  regenerateMcpToken(): Promise<void>
  restartMcp(): Promise<McpStatus>

  runShell(targets: Target[], command: string): Promise<RunOutcome<ExecResult>[]>
  runTinker(targets: Target[], code: string, options: TinkerOptions): Promise<RunOutcome<TinkerResult>[]>
  introspect(target: Target): Promise<SiteSchema>
  logFiles(target: Target): Promise<LogFile[]>
  readLog(target: Target, file: string, offset: number): Promise<LogChunk>
  artisanList(target: Target): Promise<ArtisanCommand[]>
  /** Voert `php artisan <args>` uit; uitvoer komt live binnen via 'artisan-data'. */
  artisanRun(runId: string, target: Target, args: string, columns: number): Promise<ExecResult>
  artisanCancel(runId: string): void

  terminalOpen(serverId: string, cols: number, rows: number): Promise<string>
  terminalWrite(id: string, data: string): void
  terminalResize(id: string, cols: number, rows: number): void
  terminalClose(id: string): void

  respondApproval(id: string, approved: boolean): void

  on(channel: 'state', fn: () => void): () => void
  on(channel: 'mcp-status', fn: (status: McpStatus) => void): () => void
  on(channel: 'approval', fn: (req: ApprovalRequest) => void): () => void
  on(channel: 'terminal-data', fn: (msg: { id: string; data: string }) => void): () => void
  on(channel: 'artisan-data', fn: (msg: { runId: string; data: string }) => void): () => void
  on(channel: 'terminal-exit', fn: (msg: { id: string; reason?: string }) => void): () => void
}
