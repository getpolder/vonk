import { ChevronRight, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { t } from '@shared/i18n'
import { LOCAL_SERVER_ID, type McpAccess } from '@shared/types'
import { CodeBlock, CopyButton, EnvBadge, Segmented, Switch, useFeedback } from '../ui'
import { AccessSelect } from './ServersView'

const tools = (): [string, string, string][] => [
  ['list_targets', t('Read'), t('Overview of servers and sites with their permissions')],
  ['laravel_about', t('Read'), t('php artisan about: versions, drivers and caches')],
  ['read_log', t('Read'), t('Latest lines from storage/logs, optionally filtered')],
  ['db_query', t('Read'), t('Read-only SQL in a transaction that is rolled back')],
  ['artisan', t('Read / confirm'), t('Read-only commands with read access; everything else asks for confirmation')],
  ['run_tinker', t('Confirm'), t('PHP inside the Laravel app, optionally with rollback')],
  ['run_command', t('Confirm'), t('Shell command on servers or in project folders')],
  ['list_snippets / run_snippet', t('Confirm'), t('Scripts you have made available to agents')]
]

const levels = (): [McpAccess, string, string][] => [
  ['off', t('Off'), t('Invisible to agents.')],
  ['read', t('Read'), t('Information, logs and SELECT queries. No code execution.')],
  ['confirm', t('Confirm'), t('Every run first appears as a dialog in Vonk.')],
  ['full', t('Full'), t('Run without asking. Only for local or test environments.')]
]

type Client = 'claude' | 'json' | 'stdio'

export function AgentsView({ state }: { state: StateSnapshot }) {
  const feedback = useFeedback()
  const { mcp: settings } = state.data.settings
  const [reveal, setReveal] = useState(false)
  const [client, setClient] = useState<Client>('claude')
  const [port, setPort] = useState(String(settings.port))
  const url = `http://127.0.0.1:${settings.port}/mcp`
  const token = settings.token
  const masked = '•'.repeat(12)

  const configs: Record<Client, string> = {
    claude: `claude mcp add --transport http vonk ${url} --header "Authorization: Bearer ${token}"`,
    json: JSON.stringify({ mcpServers: { vonk: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
    stdio: JSON.stringify(
      { mcpServers: { vonk: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', `Authorization: Bearer ${token}`] } } },
      null,
      2
    )
  }
  const hints: Record<Client, string> = {
    claude: t('Paste this into your terminal.'),
    json: t('For Cursor, VS Code and other clients that support HTTP (mcp.json).'),
    stdio: t('For clients that only support stdio, such as Claude Desktop. Requires Node.js.')
  }

  const regenerate = async () => {
    const ok = await feedback.confirm({
      title: t('Generate a new token?'),
      message: t('Connected agents lose access immediately and need to be connected again.'),
      confirmLabel: t('Regenerate'),
      danger: true
    })
    if (!ok) return
    await window.vonk.regenerateMcpToken()
    feedback.toast(t('New token generated'))
  }

  const setAccess = async (kind: 'server' | 'site', id: string, mcpAccess: McpAccess) => {
    if (kind === 'server') {
      const server = state.data.servers.find((s) => s.id === id)!
      await window.vonk.saveServer({ ...server, mcpAccess }, {})
    } else {
      const site = state.data.sites.find((s) => s.id === id)!
      await window.vonk.saveSite({ ...site, mcpAccess })
    }
  }

  const portValid = Number(port) > 1024 && Number(port) < 65536

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-header">
          <div className="grow">
            <h1>Agents</h1>
            <p className="muted small">{t('Let AI agents fetch information via MCP and, with your permission, run code.')}</p>
          </div>
          <span className={`badge ${state.mcp.running ? 'ok' : settings.enabled ? 'danger' : ''}`}>
            <span className={`dot ${state.mcp.running ? 'ok' : settings.enabled ? 'danger' : ''}`} />
            {state.mcp.running ? t('Active') : state.mcp.error ?? t('Disabled')}
          </span>
          <Switch checked={settings.enabled} onChange={(enabled) => window.vonk.updateSettings({ mcp: { ...settings, enabled } })} label={t('Enabled')} />
        </div>

        <div className="card">
          <div className="card-header">
            <div className="grow">
              <h2>{t('Connect an agent')}</h2>
              <p className="subtle small">{hints[client]}</p>
            </div>
            <Segmented
              value={client}
              onChange={setClient}
              options={[
                { value: 'claude', label: 'Claude Code' },
                { value: 'json', label: 'mcp.json' },
                { value: 'stdio', label: 'stdio' }
              ]}
            />
          </div>
          <div className="card-body">
            <CodeBlock code={configs[client]} display={reveal ? configs[client] : configs[client].split(token).join(masked)} />
            <dl className="dl">
              <dt>Endpoint</dt>
              <dd className="row">
                <span className="mono selectable">{url}</span>
                <CopyButton text={url} />
              </dd>
              <dt>Token</dt>
              <dd className="row">
                <span className="mono selectable">{reveal ? token : masked}</span>
                <button className="btn sm icon ghost" title={reveal ? t('Hide') : t('Show')} onClick={() => setReveal(!reveal)}>
                  {reveal ? <EyeOff /> : <Eye />}
                </button>
                <CopyButton text={token} />
                <span className="spacer" />
                <button className="btn sm ghost danger-text" onClick={regenerate}>
                  <RefreshCw /> {t('Regenerate')}
                </button>
              </dd>
            </dl>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="grow">
              <h2>{t('Access')}</h2>
              <p className="subtle small">{t('Per server (shell) and per site. New servers and sites start at ‘Read’.')}</p>
            </div>
          </div>
          {state.data.servers.length + state.data.sites.length === 0 ? (
            <div className="card-body subtle">{t('No servers or sites yet.')}</div>
          ) : (
            <table className="table">
              <tbody>
                {[...state.data.servers.map((s) => s.id), ...(state.data.sites.some((s) => s.serverId === LOCAL_SERVER_ID) ? [LOCAL_SERVER_ID] : [])].map((serverId) => {
                  const server = state.data.servers.find((s) => s.id === serverId)
                  return [
                    <tr key={serverId}>
                      <td>
                        <strong>{server?.name ?? t('Local')}</strong>
                        <span className="subtle small"> · {server ? t('shell on server') : t('shell is never available to agents')}</span>
                      </td>
                      <td />
                      <td style={{ width: 170 }}>
                        {server && <AccessSelect compact value={server.mcpAccess} onChange={(v) => setAccess('server', server.id, v)} />}
                      </td>
                    </tr>,
                    ...state.data.sites
                      .filter((s) => s.serverId === serverId)
                      .map((site) => (
                        <tr key={site.id}>
                          <td style={{ paddingLeft: 32 }}>{site.name}</td>
                          <td>
                            <EnvBadge env={site.environment} />
                          </td>
                          <td>
                            <AccessSelect compact value={site.mcpAccess} onChange={(v) => setAccess('site', site.id, v)} />
                          </td>
                        </tr>
                      ))
                  ]
                })}
              </tbody>
            </table>
          )}
          <div className="card-footer" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, alignItems: 'start' }}>
            {levels().map(([k, label, desc]) => (
              <div key={k} className="small">
                <strong>{label}</strong>
                <div className="subtle">{desc}</div>
              </div>
            ))}
          </div>
        </div>

        <details className="disclosure">
          <summary>
            <ChevronRight /> {t('Tools available to agents')}
          </summary>
          <div className="disclosure-body card">
            <table className="table">
              <tbody>
                {tools().map(([name, level, desc]) => (
                  <tr key={name}>
                    <td className="mono small" style={{ width: 220 }}>{name}</td>
                    <td className="subtle small" style={{ width: 140 }}>{level}</td>
                    <td className="small">{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <ChevronRight /> {t('Advanced')}
          </summary>
          <div className="disclosure-body card">
            <div className="card-body">
              <div className="row">
                <span style={{ width: 160 }} className="muted">{t('Port')}</span>
                <input className="input mono" style={{ width: 100 }} value={port} onChange={(e) => setPort(e.target.value)} />
                <button
                  className="btn"
                  disabled={Number(port) === settings.port || !portValid}
                  onClick={async () => {
                    await window.vonk.updateSettings({ mcp: { ...settings, port: Number(port) } })
                    feedback.toast(t('MCP now runs on port {port}. Update your agent configuration.', { port }), 'info')
                  }}
                >
                  {t('Apply')}
                </button>
                <span className="spacer" />
                <button className="btn" onClick={() => window.vonk.restartMcp().then(() => feedback.toast(t('MCP server restarted'), 'info'))}>
                  {t('Restart server')}
                </button>
              </div>
              <p className="subtle small">
                {t(
                  'Vonk only listens on 127.0.0.1, requires the token and rejects requests from a browser. Restarting disconnects open agent sessions.'
                )}
              </p>
            </div>
          </div>
        </details>
      </div>
    </div>
  )
}
