import { t } from '@shared/i18n'
import { applyParams, parseParams } from '@shared/params'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import {
  LOCAL_SERVER_ID,
  type ApprovalRequest,
  type McpAccess,
  type McpStatus,
  type Site,
  type Target,
  type TinkerResult,
  rollbackPolicy
} from '@shared/types'
import { READ_ONLY_ARTISAN, type Executor } from '../executor'
import type { Store } from '../store'

export type Approver = (req: Omit<ApprovalRequest, 'id'>) => Promise<boolean>

const MAX_TEXT = 60_000

function clip(text: string, max = MAX_TEXT): string {
  return text.length > max ? `${text.slice(0, max)}\n… [${text.length - max} characters truncated]` : text
}

function textResult(value: unknown, isError = false) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  return { content: [{ type: 'text' as const, text: clip(text) }], isError }
}

/** Compacte weergave van een tinker-resultaat voor een agent. */
export function summarizeTinker(r: TinkerResult) {
  const jsonText = r.json === null || r.json === undefined ? '' : JSON.stringify(r.json)
  return {
    ok: r.ok,
    type: r.type,
    result: jsonText && jsonText.length < 40_000 ? r.json : undefined,
    dump: !jsonText || jsonText.length >= 40_000 ? r.dump && clip(r.dump, 40_000) : undefined,
    output: r.output ? clip(r.output, 10_000) : undefined,
    dumps: r.dumps?.length ? r.dumps.slice(0, 30).map((d) => ({ line: d.line, dump: clip(d.dump, 8_000) })) : undefined,
    error: r.error ? { ...r.error, trace: r.error.trace.split('\n').slice(0, 15).join('\n') } : undefined,
    queries: r.queries.length ? r.queries.slice(0, 50) : undefined,
    durationMs: r.durationMs,
    rolledBack: r.rolledBack || undefined,
    raw: r.raw
  }
}

const RANK: Record<McpAccess, number> = { off: 0, read: 1, confirm: 2, full: 3 }

const READ_ONLY_SQL = /^\s*(select|show|explain|describe|desc|with)\b/i

export class McpHost {
  private http: HttpServer | null = null
  private transports = new Map<string, { transport: StreamableHTTPServerTransport; client: string }>()
  private status: McpStatus = { running: false, url: null, error: null }

  constructor(
    private store: Store,
    private executor: Executor,
    private approve: Approver,
    private onStatus: (s: McpStatus) => void = () => {}
  ) {}

  getStatus(): McpStatus {
    return this.status
  }

  private setStatus(s: McpStatus): void {
    this.status = s
    this.onStatus(s)
  }

  async start(): Promise<void> {
    await this.stop()
    const { enabled, port } = this.store.all.settings.mcp
    if (!enabled) return this.setStatus({ running: false, url: null, error: null })

    const http = createServer((req, res) => {
      this.handle(req, res).catch((err) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: String(err?.message ?? err) }, id: null }))
        }
      })
    })
    await new Promise<void>((resolve) => {
      http.once('error', (err: NodeJS.ErrnoException) => {
        this.setStatus({
          running: false,
          url: null,
          error: err.code === 'EADDRINUSE' ? t('Port {port} is already in use', { port }) : err.message
        })
        resolve()
      })
      http.listen(port, '127.0.0.1', () => {
        this.http = http
        this.setStatus({ running: true, url: `http://127.0.0.1:${port}/mcp`, error: null })
        resolve()
      })
    })
  }

  async stop(): Promise<void> {
    for (const { transport } of this.transports.values()) await transport.close().catch(() => {})
    this.transports.clear()
    if (this.http) {
      const http = this.http
      this.http = null
      http.closeAllConnections?.()
      await new Promise<void>((resolve) => http.close(() => resolve()))
    }
    this.setStatus({ running: false, url: null, error: null })
  }

  private authorized(req: IncomingMessage): boolean {
    const header = req.headers.authorization ?? ''
    const given = Buffer.from(header.replace(/^Bearer\s+/i, ''))
    const expected = Buffer.from(this.store.all.settings.mcp.token)
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== '/mcp') {
      res.writeHead(404).end()
      return
    }
    // Browsers mogen hier nooit bij: blokkeer elk verzoek met een Origin-header.
    if (req.headers.origin) {
      res.writeHead(403).end('Cross-origin requests are not allowed')
      return
    }
    if (!this.authorized(req)) {
      res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' })
      res.end(JSON.stringify({ error: 'Invalid or missing bearer token' }))
      return
    }

    let body: unknown
    if (req.method === 'POST') {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += (chunk as Buffer).length
        if (size > 5 * 1024 * 1024) {
          res.writeHead(413).end()
          return
        }
        chunks.push(chunk as Buffer)
      }
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        res.writeHead(400).end('Invalid JSON')
        return
      }
    }

    const sessionId = req.headers['mcp-session-id'] as string | undefined
    let entry = sessionId ? this.transports.get(sessionId) : undefined

    if (!entry) {
      if (req.method !== 'POST' || !isInitializeRequest(body)) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'No valid session' }, id: null }))
        return
      }
      const clientName =
        (body as { params?: { clientInfo?: { name?: string } } }).params?.clientInfo?.name ?? t('unknown agent')
      const holder = { client: clientName }
      const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => {
          this.transports.set(id, { transport, client: holder.client })
        }
      })
      transport.onclose = () => {
        if (transport.sessionId) this.transports.delete(transport.sessionId)
      }
      const server = this.buildServer(() => holder.client)
      await server.connect(transport)
      entry = { transport, client: clientName }
    }

    await entry.transport.handleRequest(req, res, body)
  }

  // ---------------------------------------------------------------------------
  // Toegang & doelen
  // ---------------------------------------------------------------------------

  private findSite(ref: string): Site {
    const sites = this.store.all.sites
    const needle = ref.trim().toLowerCase()
    const site =
      sites.find((s) => s.id === ref) ??
      sites.find((s) => s.name.toLowerCase() === needle) ??
      sites.filter((s) => s.name.toLowerCase().includes(needle)).at(0)
    if (!site || site.mcpAccess === 'off') throw new Error(`Site "${ref}" not found. Use list_targets.`)
    return site
  }

  private findServerId(ref: string): string {
    const needle = ref.trim().toLowerCase()
    const server =
      this.store.all.servers.find((s) => s.id === ref) ??
      this.store.all.servers.find((s) => s.name.toLowerCase() === needle || s.host.toLowerCase() === needle)
    if (!server || server.mcpAccess === 'off') throw new Error(`Server "${ref}" not found. Use list_targets.`)
    return server.id
  }

  private accessOf(target: Target): McpAccess {
    if (target.siteId) return this.store.getSite(target.siteId)?.mcpAccess ?? 'off'
    if (target.serverId === LOCAL_SERVER_ID) return 'off' // lokale shell nooit voor agents
    return this.store.getServer(target.serverId)?.mcpAccess ?? 'off'
  }

  private label(target: Target): string {
    try {
      return this.executor.resolve(target).label
    } catch {
      return target.siteId ?? target.serverId
    }
  }

  private environment(target: Target): string | undefined {
    return target.siteId ? this.store.getSite(target.siteId)?.environment : undefined
  }

  /** Controleert toegang; vraagt zo nodig om akkoord. Gooit een fout als het niet mag. */
  private async guard(
    client: string,
    targets: Target[],
    level: 'read' | 'execute',
    action: string,
    body: string,
    language: ApprovalRequest['language']
  ): Promise<void> {
    const needed = level === 'read' ? RANK.read : RANK.confirm
    const tooLow = targets.filter((t) => RANK[this.accessOf(t)] < needed)
    if (tooLow.length) {
      const names = tooLow.map((t) => `${this.label(t)} (${this.accessOf(t)})`).join(', ')
      this.store.addActivity({
        source: 'mcp',
        client,
        action,
        targetLabel: tooLow.map((t) => this.label(t)).join(', '),
        detail: body,
        status: 'denied',
        summary: t('Insufficient MCP permissions')
      })
      throw new Error(
        `Permission denied: ${names}. This action requires at least "${level === 'read' ? 'read' : 'confirm'}". ` +
          'The user can change this in Vonk.'
      )
    }
    if (level === 'execute' && targets.some((t) => this.accessOf(t) === 'confirm')) {
      const envs = [...new Set(targets.map((t) => this.environment(t)).filter(Boolean))]
      const ok = await this.approve({
        client,
        action,
        targetLabel: targets.map((t) => this.label(t)).join(', '),
        environment: envs.join(', ') || undefined,
        body,
        language
      })
      if (!ok) {
        this.store.addActivity({
          source: 'mcp',
          client,
          action,
          targetLabel: targets.map((t) => this.label(t)).join(', '),
          detail: body,
          status: 'denied',
          summary: t('Rejected by user')
        })
        throw new Error('The user rejected this action.')
      }
    }
  }

  private log(client: string, action: string, targets: Target[], detail: string, ok: boolean, summary?: string): void {
    this.store.addActivity({
      source: 'mcp',
      client,
      action,
      targetLabel: targets.map((t) => this.label(t)).join(', '),
      detail,
      status: ok ? 'ok' : 'error',
      summary
    })
  }

  private parseTargets(sites?: string[], servers?: string[]): Target[] {
    const targets: Target[] = []
    for (const s of sites ?? []) {
      const site = this.findSite(s)
      targets.push({ serverId: site.serverId, siteId: site.id })
    }
    for (const s of servers ?? []) targets.push({ serverId: this.findServerId(s) })
    if (!targets.length) throw new Error('Specify at least one site or server.')
    return targets
  }

  // ---------------------------------------------------------------------------
  // Tools
  // ---------------------------------------------------------------------------

  buildServer(clientName: () => string): McpServer {
    const server = new McpServer(
      { name: 'vonk', version: '0.1.0' },
      {
        instructions:
          "Vonk gives access to the user's Laravel sites and servers. Start with list_targets to see which " +
          'sites and servers exist and what permissions you have (read = read only, confirm = the user must approve ' +
          'every execution, full = run freely). Gather information first with laravel_about, read_log, ' +
          'db_query and read-only artisan commands before running code. Use rollback=true with run_tinker ' +
          'when you only want to try something. Be extra careful with sites whose environment is "production".'
      }
    )

    const siteArg = z.string().describe('Site id or name (see list_targets)')

    server.registerTool(
      'list_targets',
      {
        title: 'Sites and servers',
        description: 'Lists all servers and Laravel sites available to agents, with their MCP permissions.',
        inputSchema: {},
        annotations: { readOnlyHint: true }
      },
      async () => {
        const { servers, sites } = this.store.all
        const visibleSites = sites.filter((s) => s.mcpAccess !== 'off')
        return textResult({
          servers: servers
            .filter((s) => s.mcpAccess !== 'off' || visibleSites.some((site) => site.serverId === s.id))
            .map((s) => ({ id: s.id, name: s.name, host: s.host, group: s.group, access: s.mcpAccess })),
          sites: visibleSites.map((s) => ({
            id: s.id,
            name: s.name,
            server: s.serverId === LOCAL_SERVER_ID ? 'local' : this.store.getServer(s.serverId)?.name,
            path: s.path,
            environment: s.environment,
            access: s.mcpAccess,
            rollback: rollbackPolicy(s) === 'enforce' ? 'always (enforced)' : undefined,
            notes: s.notes
          }))
        })
      }
    )

    server.registerTool(
      'laravel_about',
      {
        title: 'Laravel info',
        description:
          'Returns versions (PHP, Laravel), environment, drivers (cache, queue, database, mail) and cache status of a site (php artisan about).',
        inputSchema: { site: siteArg },
        annotations: { readOnlyHint: true }
      },
      async ({ site }) => {
        const target = this.parseTargets([site])
        await this.guard(clientName(), target, 'read', 'laravel_about', 'php artisan about', 'shell')
        let r = await this.executor.artisan(target[0], 'about --json')
        if (r.exitCode !== 0) r = await this.executor.artisan(target[0], 'about')
        this.log(clientName(), 'laravel_about', target, 'php artisan about', r.exitCode === 0)
        try {
          return textResult(JSON.parse(r.stdout))
        } catch {
          return textResult(r.stdout + (r.stderr ? `\n[stderr]\n${r.stderr}` : ''), r.exitCode !== 0)
        }
      }
    )

    server.registerTool(
      'read_log',
      {
        title: 'Read log',
        description: 'Reads the last lines of the newest log file in storage/logs, optionally filtered.',
        inputSchema: {
          site: siteArg,
          lines: z.number().int().min(1).max(5000).default(200).describe('Number of lines from the end'),
          grep: z.string().optional().describe('Only lines containing this text (case-insensitive)')
        },
        annotations: { readOnlyHint: true }
      },
      async ({ site, lines, grep }) => {
        const target = this.parseTargets([site])
        const detail = `tail -n ${lines}${grep ? ` | grep ${grep}` : ''}`
        await this.guard(clientName(), target, 'read', 'read_log', detail, 'shell')
        const r = await this.executor.tailLog(target[0], lines, grep)
        this.log(clientName(), 'read_log', target, detail, r.exitCode === 0 || r.exitCode === 1)
        return textResult(r.stdout || r.stderr || '(empty)', !r.stdout && r.exitCode !== 0)
      }
    )

    server.registerTool(
      'db_query',
      {
        title: 'Read database',
        description:
          "Runs a read-only SQL query (SELECT/SHOW/EXPLAIN/DESCRIBE/WITH) through the site's database connection. " +
          'Runs in a read-only transaction that is rolled back. Use ? placeholders with bindings.',
        inputSchema: {
          site: siteArg,
          sql: z.string().describe('A single SQL statement, without a semicolon'),
          bindings: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).default([]),
          connection: z.string().optional().describe('Name of the database connection (defaults to the default connection)'),
          limit: z.number().int().min(1).max(1000).default(100).describe('Maximum number of rows in the response')
        },
        annotations: { readOnlyHint: true }
      },
      async ({ site, sql, bindings, connection, limit }) => {
        const target = this.parseTargets([site])
        const trimmed = sql.trim().replace(/;\s*$/, '')
        if (!READ_ONLY_SQL.test(trimmed) || trimmed.includes(';'))
          throw new Error('Only a single SELECT/SHOW/EXPLAIN/DESCRIBE/WITH statement is allowed.')
        if (/\b(insert|update|delete|drop|alter|truncate|create|replace|grant|revoke|into\s+outfile|into\s+dumpfile)\b/i.test(trimmed) && !/^\s*(explain|show|describe|desc)\b/i.test(trimmed))
          throw new Error('The query contains write statements; these are not allowed via db_query.')
        await this.guard(clientName(), target, 'read', 'db_query', trimmed, 'text')
        const payload = Buffer.from(JSON.stringify({ sql: trimmed, bindings, connection: connection ?? null })).toString('base64')
        const code = `
$__q = json_decode(base64_decode('${payload}'), true);
$__c = DB::connection($__q['connection']);
$__driver = $__c->getDriverName();
if ($__driver === 'mysql' || $__driver === 'mariadb') { $__c->statement('SET TRANSACTION READ ONLY'); }
$__c->beginTransaction();
try {
    if ($__driver === 'pgsql') { $__c->statement('SET TRANSACTION READ ONLY'); }
    $__rows = $__c->select($__q['sql'], $__q['bindings']);
} finally {
    $__c->rollBack();
}
['driver' => $__driver, 'count' => count($__rows), 'rows' => array_slice(array_map(fn ($r) => (array) $r, $__rows), 0, ${limit})];`
        const r = await this.executor.tinker(target[0], code)
        this.log(clientName(), 'db_query', target, trimmed, r.ok, r.error?.message)
        if (!r.ok) return textResult({ error: r.error?.message, raw: r.raw }, true)
        return textResult(r.json ?? r.dump)
      }
    )

    server.registerTool(
      'artisan',
      {
        title: 'Artisan command',
        description:
          `Runs an artisan command on a site (without "php artisan" in front), e.g. "route:list --json". ` +
          `With read access only these are allowed: ${READ_ONLY_ARTISAN.join(', ')}. Other commands require confirm/full.`,
        inputSchema: { site: siteArg, command: z.string().describe('For example: migrate:status') },
        annotations: { destructiveHint: true }
      },
      async ({ site, command }) => {
        const target = this.parseTargets([site])
        const cmd = command.trim().replace(/^(php\s+)?artisan\s+/, '')
        if (/[;&|`$<>\n]/.test(cmd)) throw new Error('Shell characters are not allowed in an artisan command.')
        const name = cmd.split(/\s+/)[0]
        const readOnly = READ_ONLY_ARTISAN.includes(name)
        await this.guard(clientName(), target, readOnly ? 'read' : 'execute', 'artisan', `php artisan ${cmd}`, 'shell')
        const r = await this.executor.artisan(target[0], cmd)
        this.log(clientName(), 'artisan', target, `php artisan ${cmd}`, r.exitCode === 0)
        return textResult({ exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr || undefined }, r.exitCode !== 0)
      }
    )

    server.registerTool(
      'run_tinker',
      {
        title: 'Run PHP/Tinker',
        description:
          'Runs PHP code inside the booted Laravel application (like tinker). The value of the last ' +
          'expression is returned (as JSON if possible). Short model names work (User::count()). ' +
          'With rollback=true everything runs in a DB transaction that is rolled back; on sites with rollback ' +
          '"always (enforced)" this happens regardless. Multiple sites at once is possible.',
        inputSchema: {
          sites: z.array(siteArg).min(1).describe('One or more sites'),
          code: z.string().describe('PHP code without <?php'),
          rollback: z.boolean().default(false).describe('Roll back database changes'),
          collect_queries: z.boolean().default(false).describe('Include the executed SQL queries')
        },
        annotations: { destructiveHint: true }
      },
      async ({ sites, code, rollback, collect_queries }) => {
        const targets = this.parseTargets(sites)
        const forced = targets.every((t) => {
          const site = t.siteId ? this.store.getSite(t.siteId) : undefined
          return site ? rollbackPolicy(site) === 'enforce' : false
        })
        await this.guard(clientName(), targets, 'execute', `run_tinker${rollback || forced ? ' (rollback)' : ''}`, code, 'php')
        const results = await this.executor.many(targets, (t) =>
          this.executor.tinker(t, code, { rollback, collectQueries: collect_queries })
        )
        for (const r of results)
          this.log(clientName(), 'run_tinker', [r.target], code, r.ok && !!r.result?.ok, r.error ?? r.result?.error?.message)
        const out = results.map((r) => ({
          target: r.label,
          ...(r.result ? summarizeTinker(r.result) : { ok: false, error: r.error })
        }))
        return textResult(out.length === 1 ? out[0] : out, out.every((o) => !o.ok))
      }
    )

    server.registerTool(
      'run_command',
      {
        title: 'Run shell command',
        description:
          'Runs a shell command on one or more servers and/or sites. For a site it runs in the project directory.',
        inputSchema: {
          command: z.string(),
          sites: z.array(siteArg).optional(),
          servers: z.array(z.string()).optional().describe('Server id or name')
        },
        annotations: { destructiveHint: true }
      },
      async ({ command, sites, servers }) => {
        const targets = this.parseTargets(sites, servers)
        await this.guard(clientName(), targets, 'execute', 'run_command', command, 'shell')
        const results = await this.executor.many(targets, (t) => this.executor.shell(t, command))
        for (const r of results)
          this.log(clientName(), 'run_command', [r.target], command, r.ok && r.result?.exitCode === 0, r.error)
        const out = results.map((r) => ({
          target: r.label,
          exitCode: r.result?.exitCode ?? null,
          stdout: r.result ? clip(r.result.stdout, 20_000) : undefined,
          stderr: r.result?.stderr ? clip(r.result.stderr, 5_000) : undefined,
          error: r.error
        }))
        return textResult(out.length === 1 ? out[0] : out)
      }
    )

    server.registerTool(
      'list_snippets',
      {
        title: 'Saved scripts',
        description: 'Lists the saved scripts/snippets that agents may run, with their group.',
        inputSchema: { group: z.string().optional().describe('Only scripts from this group (case-insensitive)') },
        annotations: { readOnlyHint: true }
      },
      async ({ group }) =>
        textResult(
          this.store.all.snippets
            .filter((s) => s.mcpExposed && (!group || (s.group ?? '').toLowerCase() === group.toLowerCase()))
            .map((s) => ({
              id: s.id,
              name: s.name,
              group: s.group ?? null,
              kind: s.kind,
              description: s.description,
              params: parseParams(s.body),
              body: s.body
            }))
        )
    )

    server.registerTool(
      'run_snippet',
      {
        title: 'Run saved script',
        description:
          'Runs a saved snippet on one or more targets. Tinker snippets require sites. ' +
          'Pass parameters ({{name}} in the script, see list_snippets) in `params`; they are inserted safely quoted.',
        inputSchema: {
          snippet: z.string().describe('Snippet id or name'),
          params: z
            .record(z.string(), z.union([z.string(), z.number()]))
            .optional()
            .describe('Values for the script parameters'),
          sites: z.array(siteArg).optional(),
          servers: z.array(z.string()).optional()
        },
        annotations: { destructiveHint: true }
      },
      async ({ snippet, params, sites, servers }) => {
        const needle = snippet.toLowerCase()
        const s = this.store.all.snippets.find(
          (x) => x.mcpExposed && (x.id === snippet || x.name.toLowerCase() === needle)
        )
        if (!s) throw new Error(`Snippet "${snippet}" not found or not exposed to agents.`)
        const targets = this.parseTargets(sites, s.kind === 'tinker' ? undefined : servers)
        const body = applyParams(s.body, s.kind, params ?? {})
        await this.guard(clientName(), targets, 'execute', `snippet: ${s.name}`, body, s.kind === 'tinker' ? 'php' : 'shell')
        if (s.kind === 'tinker') {
          const results = await this.executor.many(targets, (t) => this.executor.tinker(t, body))
          for (const r of results) this.log(clientName(), `snippet: ${s.name}`, [r.target], body, r.ok && !!r.result?.ok)
          return textResult(results.map((r) => ({ target: r.label, ...(r.result ? summarizeTinker(r.result) : { ok: false, error: r.error }) })))
        }
        const results = await this.executor.many(targets, (t) => this.executor.shell(t, body))
        for (const r of results) this.log(clientName(), `snippet: ${s.name}`, [r.target], body, r.ok && r.result?.exitCode === 0)
        return textResult(
          results.map((r) => ({
            target: r.label,
            exitCode: r.result?.exitCode ?? null,
            stdout: r.result ? clip(r.result.stdout, 20_000) : undefined,
            stderr: r.result?.stderr || undefined,
            error: r.error
          }))
        )
      }
    )

    return server
  }
}
