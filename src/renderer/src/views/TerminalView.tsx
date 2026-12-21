import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import { Plus, Server as ServerIcon, SquareTerminal, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { useTheme, type EffectiveTheme } from '../theme'
import { Empty, Popover } from '../ui'
import { t } from '@shared/i18n'

export interface TerminalTab {
  key: string
  serverId: string
  title: string
}

export const TERMINAL_THEMES: Record<EffectiveTheme, ITheme> = {
  dark: {
    background: '#18181b',
    foreground: '#e4e4e7',
    cursor: '#e4e4e7',
    selectionBackground: '#3f3f46',
    black: '#2c3038', red: '#e5605f', green: '#4cae78', yellow: '#dba13f', blue: '#4f86ec', magenta: '#b49cf0', cyan: '#4fb3c4', white: '#d8dbe0',
    brightBlack: '#707884', brightRed: '#ec7a79', brightGreen: '#6cc391', brightYellow: '#e6b75f', brightBlue: '#6b9af0', brightMagenta: '#c6b2f4', brightCyan: '#6fc6d4', brightWhite: '#ffffff'
  },
  light: {
    background: '#f5f5f6',
    foreground: '#18181b',
    cursor: '#18181b',
    selectionBackground: '#e4e4e7',
    black: '#1c2027', red: '#c4373a', green: '#23804f', yellow: '#a8670f', blue: '#2c66d6', magenta: '#7a45c9', cyan: '#147a8a', white: '#8a929f',
    brightBlack: '#565f6d', brightRed: '#d84a4d', brightGreen: '#2f9960', brightYellow: '#bf7a17', brightBlue: '#3d78e6', brightMagenta: '#8c58d8', brightCyan: '#1b8fa1', brightWhite: '#b6bcc6'
  }
}

/** Eén xterm.js-terminal gekoppeld aan een SSH-shell in het main-proces. */
export function TerminalPane({ tab, active, onStatus }: { tab: TerminalTab; active: boolean; onStatus: (connected: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const { theme } = useTheme()
  const statusRef = useRef(onStatus)
  statusRef.current = onStatus

  useEffect(() => {
    const term = new Terminal({
      fontFamily: "'SF Mono', 'JetBrains Mono', 'Cascadia Code', Menlo, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      theme: TERMINAL_THEMES[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light']
    })
    const fit = new FitAddon()
    fitRef.current = fit
    termRef.current = term
    term.loadAddon(fit)
    term.open(ref.current!)
    fit.fit()
    term.writeln(`\x1b[90m${t('Connecting to {name}…', { name: tab.title })}\x1b[0m`)

    let id: string | null = null
    let disposed = false
    const offData = window.vonk.on('terminal-data', (m) => m.id === id && term.write(m.data))
    const offExit = window.vonk.on('terminal-exit', (m) => {
      if (m.id !== id) return
      term.writeln(`\r\n\x1b[90m[${t('connection closed')}]\x1b[0m`)
      statusRef.current(false)
    })
    window.vonk
      .terminalOpen(tab.serverId, term.cols, term.rows)
      .then((termId) => {
        if (disposed) return window.vonk.terminalClose(termId)
        id = termId
        statusRef.current(true)
      })
      .catch((e: Error) => {
        term.writeln(`\r\n\x1b[31m${e.message}\x1b[0m`)
        statusRef.current(false)
      })
    const onInput = term.onData((d) => id && window.vonk.terminalWrite(id, d))
    const onResize = term.onResize(({ cols, rows }) => id && window.vonk.terminalResize(id, cols, rows))
    const observer = new ResizeObserver(() => {
      if (ref.current?.offsetParent) fit.fit()
    })
    observer.observe(ref.current!)

    return () => {
      disposed = true
      observer.disconnect()
      onInput.dispose()
      onResize.dispose()
      offData()
      offExit()
      if (id) window.vonk.terminalClose(id)
      term.dispose()
    }
  }, [tab.serverId, tab.title])

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = TERMINAL_THEMES[theme]
  }, [theme])

  useEffect(() => {
    if (active)
      requestAnimationFrame(() => {
        fitRef.current?.fit()
        termRef.current?.focus()
      })
  }, [active])

  return <div className="terminal-host" ref={ref} style={{ display: active ? 'block' : 'none' }} />
}

export function TerminalView(props: {
  state: StateSnapshot
  visible: boolean
  tabs: TerminalTab[]
  active: string | null
  onActivate: (key: string) => void
  onOpen: (serverId: string) => void
  onClose: (key: string) => void
}) {
  const [connected, setConnected] = useState<Record<string, boolean>>({})
  const [picker, setPicker] = useState(false)
  const plus = useRef<HTMLButtonElement>(null)
  const closePicker = useCallback(() => setPicker(false), [])
  const servers = props.state.data.servers

  return (
    <div style={{ display: props.visible ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {props.tabs.length > 0 && (
        <div className="term-tabs">
          {props.tabs.map((tb) => (
            <div key={tb.key} className={`term-tab ${tb.key === props.active ? 'active' : ''}`} onClick={() => props.onActivate(tb.key)}>
              <span className={`dot ${connected[tb.key] ? 'ok' : ''}`} />
              {tb.title}
              <button
                className="btn icon sm ghost"
                style={{ width: 20, height: 20 }}
                title={t('Close')}
                onClick={(e) => {
                  e.stopPropagation()
                  props.onClose(tb.key)
                }}
              >
                <X size={12} />
              </button>
            </div>
          ))}
          <button ref={plus} className="btn icon sm ghost" title={t('New session')} style={{ alignSelf: 'center', marginLeft: 4 }} onClick={() => setPicker(!picker)}>
            <Plus />
          </button>
          <Popover anchor={plus} open={picker} onClose={closePicker}>
            <div className="menu">
              <div className="menu-label">{t('Connect to')}</div>
              {servers.map((s) => (
                <button key={s.id} className="menu-item" onClick={() => (closePicker(), props.onOpen(s.id))}>
                  <ServerIcon /> {s.name}
                </button>
              ))}
            </div>
          </Popover>
        </div>
      )}
      {!props.tabs.length && (
        <Empty icon={<SquareTerminal />} title={t('No open sessions')}>
          {servers.length ? (
            <span className="col" style={{ alignItems: 'center', marginTop: 8 }}>
              <span className="row wrap" style={{ justifyContent: 'center' }}>
                {servers.map((s) => (
                  <button key={s.id} className="btn" onClick={() => props.onOpen(s.id)}>
                    <ServerIcon /> {s.name}
                  </button>
                ))}
              </span>
            </span>
          ) : (
            t('Add a server under Servers first.')
          )}
        </Empty>
      )}
      {props.tabs.map((t) => (
        <TerminalPane
          key={t.key}
          tab={t}
          active={props.visible && t.key === props.active}
          onStatus={(c) => setConnected((s) => ({ ...s, [t.key]: c }))}
        />
      ))}
    </div>
  )
}
