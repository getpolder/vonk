import { ChevronRight, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { LOCAL_SERVER_ID, type McpAccess } from '@shared/types'
import { CodeBlock, CopyButton, EnvBadge, Segmented, Switch, useFeedback } from '../ui'
import { AccessSelect } from './ServersView'

const TOOLS: [string, string, string][] = [
  ['list_targets', 'Lezen', 'Overzicht van servers en sites met hun rechten'],
  ['laravel_about', 'Lezen', 'php artisan about: versies, drivers en caches'],
  ['read_log', 'Lezen', 'Laatste regels van storage/logs, optioneel gefilterd'],
  ['db_query', 'Lezen', 'Read-only SQL in een transactie die wordt teruggedraaid'],
  ['artisan', 'Lezen / bevestigen', 'Read-only commando’s met leesrechten; de rest vraagt bevestiging'],
  ['run_tinker', 'Bevestigen', 'PHP binnen de Laravel-app, optioneel met rollback'],
  ['run_command', 'Bevestigen', 'Shell-commando op servers of in projectmappen'],
  ['list_snippets / run_snippet', 'Bevestigen', 'Scripts die je voor agents hebt vrijgegeven']
]

const LEVELS: [McpAccess, string, string][] = [
  ['off', 'Uit', 'Onzichtbaar voor agents.'],
  ['read', 'Lezen', 'Informatie, logs en SELECT-queries. Geen code uitvoeren.'],
  ['confirm', 'Bevestigen', 'Elke uitvoering verschijnt eerst als dialoog in Vonk.'],
  ['full', 'Volledig', 'Uitvoeren zonder te vragen. Alleen voor lokale of testomgevingen.']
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
    claude: 'Plak dit in je terminal.',
    json: 'Voor Cursor, VS Code en andere clients die HTTP ondersteunen (mcp.json).',
    stdio: 'Voor clients die alleen stdio ondersteunen, zoals Claude Desktop. Vereist Node.js.'
  }

  const regenerate = async () => {
    const ok = await feedback.confirm({
      title: 'Nieuwe token genereren?',
      message: 'Gekoppelde agents verliezen direct hun toegang en moeten opnieuw gekoppeld worden.',
      confirmLabel: 'Vernieuwen',
      danger: true
    })
    if (!ok) return
    await window.vonk.regenerateMcpToken()
    feedback.toast('Nieuwe token gegenereerd')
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
            <p className="muted small">Laat AI-agents via MCP informatie ophalen en, met jouw toestemming, code uitvoeren.</p>
          </div>
          <span className={`badge ${state.mcp.running ? 'ok' : settings.enabled ? 'danger' : ''}`}>
            <span className={`dot ${state.mcp.running ? 'ok' : settings.enabled ? 'danger' : ''}`} />
            {state.mcp.running ? 'Actief' : state.mcp.error ?? 'Uitgeschakeld'}
          </span>
          <Switch checked={settings.enabled} onChange={(enabled) => window.vonk.updateSettings({ mcp: { ...settings, enabled } })} label="Ingeschakeld" />
        </div>

        <div className="card">
          <div className="card-header">
            <div className="grow">
              <h2>Agent koppelen</h2>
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
                <button className="btn sm icon ghost" title={reveal ? 'Verbergen' : 'Tonen'} onClick={() => setReveal(!reveal)}>
                  {reveal ? <EyeOff /> : <Eye />}
                </button>
                <CopyButton text={token} />
                <span className="spacer" />
                <button className="btn sm ghost danger-text" onClick={regenerate}>
                  <RefreshCw /> Vernieuwen
                </button>
              </dd>
            </dl>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="grow">
              <h2>Toegang</h2>
              <p className="subtle small">Per server (shell) en per site. Nieuwe servers en sites starten op ‘Lezen’.</p>
            </div>
          </div>
          {state.data.servers.length + state.data.sites.length === 0 ? (
            <div className="card-body subtle">Nog geen servers of sites.</div>
          ) : (
            <table className="table">
              <tbody>
                {[...state.data.servers.map((s) => s.id), ...(state.data.sites.some((s) => s.serverId === LOCAL_SERVER_ID) ? [LOCAL_SERVER_ID] : [])].map((serverId) => {
                  const server = state.data.servers.find((s) => s.id === serverId)
                  return [
                    <tr key={serverId}>
                      <td>
                        <strong>{server?.name ?? 'Lokaal'}</strong>
                        <span className="subtle small"> {server ? '· shell op server' : '· shell is nooit beschikbaar voor agents'}</span>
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
            {LEVELS.map(([k, label, desc]) => (
              <div key={k} className="small">
                <strong>{label}</strong>
                <div className="subtle">{desc}</div>
              </div>
            ))}
          </div>
        </div>

        <details className="disclosure">
          <summary>
            <ChevronRight /> Beschikbare tools voor agents
          </summary>
          <div className="disclosure-body card">
            <table className="table">
              <tbody>
                {TOOLS.map(([name, level, desc]) => (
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
            <ChevronRight /> Geavanceerd
          </summary>
          <div className="disclosure-body card">
            <div className="card-body">
              <div className="row">
                <span style={{ width: 160 }} className="muted">Poort</span>
                <input className="input mono" style={{ width: 100 }} value={port} onChange={(e) => setPort(e.target.value)} />
                <button
                  className="btn"
                  disabled={Number(port) === settings.port || !portValid}
                  onClick={async () => {
                    await window.vonk.updateSettings({ mcp: { ...settings, port: Number(port) } })
                    feedback.toast(`MCP draait nu op poort ${port}. Pas je agent-configuratie aan.`, 'info')
                  }}
                >
                  Toepassen
                </button>
                <span className="spacer" />
                <button className="btn" onClick={() => window.vonk.restartMcp().then(() => feedback.toast('MCP-server herstart', 'info'))}>
                  Server herstarten
                </button>
              </div>
              <p className="subtle small">
                Vonk luistert alleen op 127.0.0.1, vereist de token en weigert verzoeken vanuit een browser. Bij herstarten
                worden open sessies van agents verbroken.
              </p>
            </div>
          </div>
        </details>
      </div>
    </div>
  )
}
