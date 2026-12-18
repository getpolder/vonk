import {
  Bot,
  ExternalLink,
  FileCode2,
  Globe,
  History,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Search,
  Server as ServerIcon,
  Settings as SettingsIcon,
  SquareChevronRight,
  SquareTerminal,
  Sun,
  Zap
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { StateSnapshot } from '@shared/api'
import { LOCAL_SERVER_ID, type ThemePreference } from '@shared/types'
import { ApprovalDialog } from './components/ApprovalDialog'
import { CommandPalette, type Command } from './components/CommandPalette'
import { usePersistent, useVonkState } from './state'
import { ThemeProvider, useTheme } from './theme'
import { FeedbackProvider, Kbd, MOD } from './ui'
import { ActivityView } from './views/ActivityView'
import { AgentsView } from './views/AgentsView'
import { ArtisanView, type ArtisanRequest } from './views/ArtisanView'
import { LogsView } from './views/LogsView'
import { ScriptsView, type ScriptsRequest, type SnippetDraft } from './views/ScriptsView'
import { ServersView } from './views/ServersView'
import { SettingsView } from './views/SettingsView'
import { TerminalView, type TerminalTab } from './views/TerminalView'
import { TinkerView, type TinkerContext } from './views/TinkerView'

type View = 'tinker' | 'artisan' | 'scripts' | 'terminal' | 'logs' | 'servers' | 'agents' | 'activity' | 'settings'

const NAV: { id: View; label: string; icon: ReactNode; section: 'work' | 'manage' }[] = [
  { id: 'tinker', label: 'Tinker', icon: <Zap />, section: 'work' },
  { id: 'artisan', label: 'Artisan', icon: <SquareChevronRight />, section: 'work' },
  { id: 'scripts', label: 'Scripts', icon: <FileCode2 />, section: 'work' },
  { id: 'terminal', label: 'Terminal', icon: <SquareTerminal />, section: 'work' },
  { id: 'logs', label: 'Logs', icon: <ScrollText />, section: 'work' },
  { id: 'servers', label: 'Servers', icon: <ServerIcon />, section: 'manage' },
  { id: 'agents', label: 'Agents', icon: <Bot />, section: 'manage' },
  { id: 'activity', label: 'Activiteit', icon: <History />, section: 'manage' }
]

const THEME_ICON: Record<ThemePreference, ReactNode> = { system: <Monitor />, light: <Sun />, dark: <Moon /> }
const THEME_LABEL: Record<ThemePreference, string> = { system: 'Systeem', light: 'Licht', dark: 'Donker' }

export function App() {
  const { state } = useVonkState()
  if (!state) return <div className="loading">Vonk laden…</div>
  return (
    <ThemeProvider preference={state.data.settings.theme ?? 'system'}>
      <FeedbackProvider>
        <Shell state={state} />
      </FeedbackProvider>
    </ThemeProvider>
  )
}

function Shell({ state }: { state: StateSnapshot }) {
  const { preference, setPreference } = useTheme()
  const [view, setView] = usePersistent<View>('view', 'tinker')
  const [artisanRequest, setArtisanRequest] = useState<ArtisanRequest | null>(null)
  const [artisanSeen, setArtisanSeen] = useState(false)
  if (view === 'artisan' && !artisanSeen) setArtisanSeen(true)
  const [tinkerRequest, setTinkerRequest] = useState<{ siteId: string; nonce: number } | null>(null)
  const [terminals, setTerminals] = useState<TerminalTab[]>([])
  const [activeTerm, setActiveTerm] = useState<string | null>(null)
  const [scriptsRequest, setScriptsRequest] = useState<ScriptsRequest | null>(null)
  const [serverFocus, setServerFocus] = useState<{ id: string; nonce: number } | null>(null)
  const [palette, setPalette] = useState(false)
  const [tinkerCtx, setTinkerCtx] = useState<TinkerContext | null>(null)
  const [collapsed, setCollapsed] = usePersistent<boolean>('sidebar:collapsed', false)
  const toggleSidebar = () => setCollapsed((c) => !c)

  const openTerminal = (serverId: string) => {
    const server = state.data.servers.find((s) => s.id === serverId)
    if (!server) return
    const tab = { key: crypto.randomUUID(), serverId, title: server.name }
    setTerminals((t) => [...t, tab])
    setActiveTerm(tab.key)
    setView('terminal')
  }

  const closeTerminal = (key: string) => {
    const next = terminals.filter((x) => x.key !== key)
    setTerminals(next)
    if (activeTerm === key) setActiveTerm(next.at(-1)?.key ?? null)
  }

  const openTinker = (siteId: string) => {
    const site = state.data.sites.find((s) => s.id === siteId)
    if (!site) return
    setTinkerRequest({ siteId, nonce: Date.now() })
    setView('tinker')
  }

  const openArtisan = (siteId: string, command?: string) => {
    setArtisanRequest({ siteId, command, nonce: Date.now() })
    setView('artisan')
  }

  const openScript = (req: Omit<ScriptsRequest, 'nonce'>) => {
    setScriptsRequest({ ...req, nonce: Date.now() })
    setView('scripts')
  }

  const cycleTheme = () => setPreference(preference === 'system' ? 'light' : preference === 'light' ? 'dark' : 'system')

  // Sneltoetsen: palette en navigatie
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation() // anders vangt Monaco Ctrl/Cmd+K als akkoord-toets
        setPalette((p) => !p)
      } else if (mod && /^[1-9]$/.test(e.key)) {
        e.preventDefault()
        const all: View[] = [...NAV.map((n) => n.id), 'settings']
        setView(all[Number(e.key) - 1])
      } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        // Niet afvangen in de terminal: Ctrl+B is daar o.a. de tmux-prefix.
        if ((e.target as HTMLElement | null)?.closest?.('.terminal-host')) return
        e.preventDefault()
        e.stopPropagation()
        setCollapsed((c) => !c)
      } else if (mod && e.key === ',') {
        e.preventDefault()
        setView('settings')
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [setView, setCollapsed])

  const commands = useMemo<Command[]>(() => {
    const serverName = (id: string) =>
      id === LOCAL_SERVER_ID ? 'lokaal' : state.data.servers.find((s) => s.id === id)?.name ?? ''
    return [
      ...state.data.servers.map((s) => ({
        id: `term:${s.id}`,
        group: 'Verbinden',
        label: s.name,
        hint: `${s.username}@${s.host}`,
        keywords: `ssh terminal ${s.group ?? ''}`,
        icon: <SquareTerminal />,
        run: () => openTerminal(s.id)
      })),
      ...state.data.sites.map((s) => ({
        id: `tinker:${s.id}`,
        group: 'Tinker op site',
        label: s.name,
        hint: serverName(s.serverId),
        keywords: `${s.environment} ${s.path}`,
        icon: <Zap />,
        run: () => openTinker(s.id)
      })),
      ...state.data.sites.map((s) => ({
        id: `artisan:${s.id}`,
        group: 'Artisan op site',
        label: s.name,
        hint: serverName(s.serverId),
        keywords: `artisan ${s.environment}`,
        icon: <SquareChevronRight />,
        run: () => openArtisan(s.id)
      })),
      ...state.data.snippets.map((s) => ({
        id: `script:${s.id}`,
        group: 'Scripts',
        label: s.name,
        hint: [s.group, s.kind === 'shell' ? 'shell' : 'tinker'].filter(Boolean).join(' · '),
        keywords: [s.description, s.group].filter(Boolean).join(' '),
        icon: <FileCode2 />,
        run: () => openScript({ snippetId: s.id })
      })),
      ...state.data.servers.map((s) => ({
        id: `ext:${s.id}`,
        group: 'Openen in eigen terminal',
        label: s.name,
        hint: 'extern',
        icon: <ExternalLink />,
        run: () => void window.vonk.openExternalSsh(s.id)
      })),
      ...state.data.servers.map((s) => ({
        id: `srv:${s.id}`,
        group: 'Serverdetails',
        label: s.name,
        icon: <ServerIcon />,
        run: () => {
          setServerFocus({ id: s.id, nonce: Date.now() })
          setView('servers')
        }
      })),
      ...[...NAV, { id: 'settings' as View, label: 'Instellingen', icon: <SettingsIcon /> }].map((n) => ({
        id: `nav:${n.id}`,
        group: 'Ga naar',
        label: n.label,
        icon: n.icon,
        run: () => setView(n.id)
      })),
      ...(['system', 'light', 'dark'] as ThemePreference[]).map((t) => ({
        id: `theme:${t}`,
        group: 'Weergave',
        label: `Thema: ${THEME_LABEL[t]}`,
        keywords: 'theme licht donker dark light',
        icon: THEME_ICON[t],
        run: () => setPreference(t)
      })),
      {
        id: 'sidebar',
        group: 'Weergave',
        label: collapsed ? 'Zijbalk uitklappen' : 'Zijbalk inklappen',
        hint: `${MOD}B`,
        keywords: 'sidebar menu focus',
        icon: collapsed ? <PanelLeftOpen /> : <PanelLeftClose />,
        run: toggleSidebar
      }
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.data, preference, collapsed])

  return (
    <div className={`app platform-${state.platform} ${collapsed ? 'collapsed' : ''}`}>
      <nav className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Zap />
          </span>
          <span className="label">Vonk</span>
        </div>
        <button className="search-trigger" onClick={() => setPalette(true)} title={collapsed ? `Zoeken (${MOD}K)` : undefined}>
          <Search />
          <span className="grow label">Zoeken…</span>
          <Kbd>{MOD}K</Kbd>
        </button>
                {NAV.filter((n) => n.section === 'work').map((n) => (
          <NavItem key={n.id} collapsed={collapsed} active={view === n.id} icon={n.icon} label={n.label} onClick={() => setView(n.id)}>
            {n.id === 'terminal' && terminals.length > 0 && <span className="count">{terminals.length}</span>}
          </NavItem>
        ))}
        <div className="nav-gap" />
        {NAV.filter((n) => n.section === 'manage').map((n) => (
          <NavItem key={n.id} collapsed={collapsed} active={view === n.id} icon={n.icon} label={n.label} onClick={() => setView(n.id)}>
            {n.id === 'agents' && (
              <span className={`dot alert ${state.mcp.running ? 'ok' : state.data.settings.mcp.enabled ? 'danger' : ''}`} />
            )}
          </NavItem>
        ))}
        <div className="spacer" />
        <NavItem collapsed={collapsed} active={view === 'settings'} icon={<SettingsIcon />} label="Instellingen" onClick={() => setView('settings')} />
        <NavItem
          active={false}
          icon={collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          label="Inklappen"
          tooltip={`${collapsed ? 'Zijbalk uitklappen' : 'Zijbalk inklappen'} (${MOD}B)`}
          onClick={toggleSidebar}
        />
      </nav>

      <main className="main">
        {view === 'tinker' && (
          <TinkerView
            state={state}
            request={tinkerRequest}
            onSaveSnippet={(body) => openScript({ draft: { name: '', kind: 'tinker', body, description: '', mcpExposed: false } as SnippetDraft })}
            onGoServers={() => setView('servers')}
            onContext={setTinkerCtx}
          />
        )}
        {/* Blijft gemount: uitvoer en een lopend commando gaan niet verloren bij wisselen van pagina. */}
        {artisanSeen && (
          <div className="view-keep" style={{ display: view === 'artisan' ? 'flex' : 'none' }}>
            <ArtisanView state={state} request={artisanRequest} />
          </div>
        )}
        {view === 'scripts' && <ScriptsView state={state} request={scriptsRequest} />}
        {view === 'servers' && (
          <ServersView state={state} focus={serverFocus} onOpenTerminal={openTerminal} onOpenTinker={openTinker} onOpenArtisan={openArtisan} />
        )}
        {view === 'logs' && <LogsView state={state} />}
        {view === 'agents' && <AgentsView state={state} />}
        {view === 'activity' && <ActivityView />}
        {view === 'settings' && <SettingsView state={state} />}
        {/* Terminals blijven gemount zodat sessies doorlopen bij wisselen van view. */}
        <TerminalView
          state={state}
          visible={view === 'terminal'}
          tabs={terminals}
          active={activeTerm}
          onActivate={setActiveTerm}
          onOpen={openTerminal}
          onClose={closeTerminal}
        />
      </main>

      <footer className="statusbar">
        <button onClick={() => setView('agents')} title="MCP-server">
          <span className={`dot ${state.mcp.running ? 'ok' : state.data.settings.mcp.enabled ? 'danger' : ''}`} />
          {state.mcp.running ? `MCP actief op poort ${state.data.settings.mcp.port}` : state.mcp.error ?? 'MCP uit'}
        </button>
        <span>
          {state.data.servers.length} server{state.data.servers.length === 1 ? '' : 's'} · {state.data.sites.length} site
          {state.data.sites.length === 1 ? '' : 's'}
        </span>
        {view === 'tinker' && tinkerCtx && (
          <span className="status-ctx" title="Van de laatste uitvoering">
            {tinkerCtx.label}
            {tinkerCtx.laravel && <span>Laravel {tinkerCtx.laravel}</span>}
            <span>PHP {tinkerCtx.php}</span>
          </span>
        )}
        <span className="spacer" />
        <button onClick={cycleTheme} title="Thema wisselen">
          {THEME_ICON[preference]} {THEME_LABEL[preference]}
        </button>
      </footer>

      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      <ApprovalDialog />
    </div>
  )
}

function NavItem(props: {
  active: boolean
  icon: ReactNode
  label: string
  tooltip?: string
  collapsed?: boolean
  onClick: () => void
  children?: ReactNode
}) {
  return (
    <button
      className={`nav-item ${props.active ? 'active' : ''}`}
      onClick={props.onClick}
      title={props.tooltip ?? (props.collapsed ? props.label : undefined)}
      aria-label={props.label}
    >
      {props.icon}
      <span className="label">{props.label}</span>
      {props.children}
    </button>
  )
}
