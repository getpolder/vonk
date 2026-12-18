import { useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { LOCAL_SERVER_ID, MCP_ACCESS_LABELS, type McpAccess } from '@shared/types'
import { EnvBadge } from '../components/common'

const TOOLS: [string, string, string][] = [
  ['list_targets', 'read', 'Overzicht van servers en sites met rechten'],
  ['laravel_about', 'read', 'php artisan about (versies, drivers, caches)'],
  ['read_log', 'read', 'Laatste regels van storage/logs, met filter'],
  ['db_query', 'read', 'Read-only SQL in een teruggedraaide transactie'],
  ['artisan', 'read / confirm', 'Read-only commando’s met leesrechten, de rest vereist confirm/full'],
  ['run_tinker', 'confirm', 'PHP in de Laravel-app, optioneel met rollback, op meerdere sites'],
  ['run_command', 'confirm', 'Shell-commando op servers of in projectmappen'],
  ['list_snippets / run_snippet', 'confirm', 'Opgeslagen scripts die je hebt vrijgegeven']
]

export function McpView({ state }: { state: StateSnapshot }) {
  const { settings } = state.data
  const [showToken, setShowToken] = useState(false)
  const [port, setPort] = useState(String(settings.mcp.port))
  const url = `http://127.0.0.1:${settings.mcp.port}/mcp`
  const token = settings.mcp.token

  const claudeCode = `claude mcp add --transport http vonk ${url} --header "Authorization: Bearer ${token}"`
  const jsonConfig = JSON.stringify(
    { mcpServers: { vonk: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2
  )
  const stdioConfig = JSON.stringify(
    {
      mcpServers: {
        vonk: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', `Authorization: Bearer ${token}`] }
      }
    },
    null,
    2
  )
  const mask = (s: string) => (showToken ? s : s.split(token).join('•'.repeat(12)))

  const setAccess = async (kind: 'server' | 'site', id: string, mcpAccess: McpAccess) => {
    if (kind === 'server') {
      const server = state.data.servers.find((s) => s.id === id)!
      await window.vonk.saveServer({ ...server, mcpAccess }, {})
    } else {
      const site = state.data.sites.find((s) => s.id === id)!
      await window.vonk.saveSite({ ...site, mcpAccess })
    }
  }

  return (
    <div className="page">
      <div className="toolbar">
        <h1 className="grow">MCP-server</h1>
        <span className={`status-dot ${state.mcp.running ? 'on' : 'off'}`} />
        <span>{state.mcp.running ? `Actief op ${state.mcp.url}` : state.mcp.error ?? 'Uitgeschakeld'}</span>
      </div>

      <div className="card">
        <div className="row wrap">
          <label className="check">
            <input
              type="checkbox"
              checked={settings.mcp.enabled}
              onChange={(e) => window.vonk.updateSettings({ mcp: { ...settings.mcp, enabled: e.target.checked } })}
            />
            MCP-server inschakelen
          </label>
          <span className="spacer" />
          <span>Poort</span>
          <input className="narrow" value={port} onChange={(e) => setPort(e.target.value)} />
          <button
            disabled={Number(port) === settings.mcp.port || !(Number(port) > 1024 && Number(port) < 65536)}
            onClick={() => window.vonk.updateSettings({ mcp: { ...settings.mcp, port: Number(port) } })}
          >
            Toepassen
          </button>
          <button onClick={() => window.vonk.restartMcp()}>Herstart</button>
        </div>
        <p className="muted small">
          De server luistert alleen op 127.0.0.1 en vereist de bearer token. Verzoeken uit een browser (met Origin-header)
          worden geweigerd.
        </p>
        <div className="row">
          <span>Token</span>
          <code className="grow mono">{showToken ? token : '•'.repeat(24)}</code>
          <button onClick={() => setShowToken(!showToken)}>{showToken ? 'Verberg' : 'Toon'}</button>
          <button onClick={() => navigator.clipboard.writeText(token)}>Kopieer</button>
          <button
            className="danger"
            onClick={() => confirm('Nieuwe token genereren? Bestaande agents moeten opnieuw gekoppeld worden.') && window.vonk.regenerateMcpToken()}
          >
            Vernieuwen
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Koppelen</h3>
        <p className="muted small">Claude Code:</p>
        <div className="copy-block">
          <pre className="out">{mask(claudeCode)}</pre>
          <button onClick={() => navigator.clipboard.writeText(claudeCode)}>Kopieer</button>
        </div>
        <p className="muted small">Cursor, VS Code en andere clients met HTTP-ondersteuning (mcp.json):</p>
        <div className="copy-block">
          <pre className="out">{mask(jsonConfig)}</pre>
          <button onClick={() => navigator.clipboard.writeText(jsonConfig)}>Kopieer</button>
        </div>
        <p className="muted small">Clients die alleen stdio ondersteunen (bv. Claude Desktop), via mcp-remote:</p>
        <div className="copy-block">
          <pre className="out">{mask(stdioConfig)}</pre>
          <button onClick={() => navigator.clipboard.writeText(stdioConfig)}>Kopieer</button>
        </div>
      </div>

      <div className="card">
        <h3>Rechten per server en site</h3>
        <p className="muted small">
          Agents zien alleen wat niet op "uit" staat. Bij "bevestigen" verschijnt bij elke uitvoering een dialoog in Vonk.
          Shell op je lokale machine is nooit beschikbaar voor agents.
        </p>
        <table className="table">
          <tbody>
            {state.data.servers.map((server) => (
              <tr key={server.id}>
                <td>
                  <strong>{server.name}</strong> <span className="muted small">(shell op server)</span>
                </td>
                <td />
                <td>
                  <select value={server.mcpAccess} onChange={(e) => setAccess('server', server.id, e.target.value as McpAccess)}>
                    {(Object.keys(MCP_ACCESS_LABELS) as McpAccess[]).map((k) => (
                      <option key={k} value={k}>
                        {MCP_ACCESS_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
            {state.data.sites.map((site) => (
              <tr key={site.id}>
                <td>
                  ↳ {site.name}{' '}
                  <span className="muted small">
                    @ {site.serverId === LOCAL_SERVER_ID ? 'lokaal' : state.data.servers.find((s) => s.id === site.serverId)?.name}
                  </span>
                </td>
                <td>
                  <EnvBadge env={site.environment} />
                </td>
                <td>
                  <select value={site.mcpAccess} onChange={(e) => setAccess('site', site.id, e.target.value as McpAccess)}>
                    {(Object.keys(MCP_ACCESS_LABELS) as McpAccess[]).map((k) => (
                      <option key={k} value={k}>
                        {MCP_ACCESS_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Tools voor agents</h3>
        <table className="table">
          <tbody>
            {TOOLS.map(([name, level, desc]) => (
              <tr key={name}>
                <td className="mono">{name}</td>
                <td className="muted small">{level}</td>
                <td>{desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
