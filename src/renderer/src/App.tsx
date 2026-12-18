import { useState } from 'react'
import type { Snippet } from '@shared/types'
import { ApprovalDialog } from './components/common'
import { useVonkState } from './state'
import { ActivityView } from './views/ActivityView'
import { McpView } from './views/McpView'
import { ScriptsView } from './views/ScriptsView'
import { ServersView } from './views/ServersView'
import { TerminalPane, type TerminalTab } from './views/TerminalView'
import { TinkerView } from './views/TinkerView'

type View = 'tinker' | 'scripts' | 'servers' | 'terminal' | 'activity' | 'mcp'

const NAV: [View, string, string][] = [
  ['tinker', 'Tinker', '⚡'],
  ['scripts', 'Scripts', '▤'],
  ['terminal', 'Terminal', '›_'],
  ['servers', 'Servers', '◫'],
  ['activity', 'Activiteit', '☰'],
  ['mcp', 'MCP', '⌬']
]

export function App() {
  const { state } = useVonkState()
  const [view, setView] = useState<View>('tinker')
  const [terminals, setTerminals] = useState<TerminalTab[]>([])
  const [activeTerm, setActiveTerm] = useState<string | null>(null)
  const [snippetDraft, setSnippetDraft] = useState<(Omit<Snippet, 'id'> & { id?: string }) | null>(null)

  if (!state) return <div className="loading">Vonk laden…</div>

  const openTerminal = (serverId: string) => {
    const server = state.data.servers.find((s) => s.id === serverId)
    if (!server) return
    const tab = { key: crypto.randomUUID(), serverId, title: server.name }
    setTerminals((t) => [...t, tab])
    setActiveTerm(tab.key)
    setView('terminal')
  }

  const closeTerminal = (key: string) => {
    setTerminals((t) => {
      const next = t.filter((x) => x.key !== key)
      if (activeTerm === key) setActiveTerm(next.at(-1)?.key ?? null)
      return next
    })
  }

  return (
    <div className={`app platform-${state.platform}`}>
      <nav className="sidebar">
        <div className="brand">
          <span className="spark">✦</span> Vonk
        </div>
        {NAV.map(([id, label, icon]) => (
          <button key={id} className={`nav ${view === id ? 'active' : ''}`} onClick={() => (setSnippetDraft(null), setView(id))}>
            <span className="icon">{icon}</span>
            {label}
            {id === 'terminal' && terminals.length > 0 && <span className="count">{terminals.length}</span>}
          </button>
        ))}
        <div className="spacer" />
        <div className="quick">
          <div className="muted small">Snel verbinden</div>
          {state.data.servers.map((s) => (
            <button key={s.id} className="quick-item" onClick={() => openTerminal(s.id)} title={`${s.username}@${s.host}`}>
              {s.name}
            </button>
          ))}
        </div>
        <div className={`mcp-pill ${state.mcp.running ? 'on' : 'off'}`} onClick={() => setView('mcp')}>
          <span className="status-dot" /> MCP {state.mcp.running ? `:${state.data.settings.mcp.port}` : 'uit'}
        </div>
      </nav>

      <main className="main">
        {view === 'tinker' && (
          <TinkerView
            state={state}
            onSaveSnippet={(body) => {
              setSnippetDraft({ name: '', kind: 'tinker', body, description: '', mcpExposed: false })
              setView('scripts')
            }}
          />
        )}
        {view === 'scripts' && <ScriptsView state={state} initialDraft={snippetDraft} />}
        {view === 'servers' && <ServersView state={state} onOpenTerminal={openTerminal} />}
        {view === 'activity' && <ActivityView />}
        {view === 'mcp' && <McpView state={state} />}

        {/* Terminals blijven gemount zodat sessies doorlopen bij wisselen van view. */}
        <div className="terminals" style={{ display: view === 'terminal' ? 'flex' : 'none' }}>
          <div className="term-tabs">
            {terminals.map((t) => (
              <div key={t.key} className={`term-tab ${t.key === activeTerm ? 'active' : ''}`} onClick={() => setActiveTerm(t.key)}>
                {t.title}
                <button className="ghost" onClick={(e) => (e.stopPropagation(), closeTerminal(t.key))}>
                  ✕
                </button>
              </div>
            ))}
          </div>
          {!terminals.length && (
            <div className="empty">
              <p>Kies een server in de zijbalk om een SSH-sessie te openen.</p>
            </div>
          )}
          {terminals.map((t) => (
            <TerminalPane key={t.key} tab={t} active={view === 'terminal' && t.key === activeTerm} />
          ))}
        </div>
      </main>
      <ApprovalDialog />
    </div>
  )
}
