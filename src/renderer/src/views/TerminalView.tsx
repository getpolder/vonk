import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef } from 'react'

export interface TerminalTab {
  key: string
  serverId: string
  title: string
}

/** Eén xterm.js-terminal gekoppeld aan een SSH-shell in het main-proces. */
export function TerminalPane({ tab, active }: { tab: TerminalTab; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const termRef = useRef<Terminal | null>(null)

  useEffect(() => {
    const term = new Terminal({
      fontFamily: 'JetBrains Mono, Menlo, Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      theme: { background: '#16181d', foreground: '#cad3f5' }
    })
    const fit = new FitAddon()
    fitRef.current = fit
    termRef.current = term
    term.loadAddon(fit)
    term.open(ref.current!)
    fit.fit()
    term.writeln(`\x1b[90mVerbinden met ${tab.title}…\x1b[0m`)

    let id: string | null = null
    let disposed = false
    const offData = window.vonk.on('terminal-data', (m) => m.id === id && term.write(m.data))
    const offExit = window.vonk.on('terminal-exit', (m) => {
      if (m.id === id) term.writeln('\r\n\x1b[90m[verbinding gesloten]\x1b[0m')
    })
    window.vonk
      .terminalOpen(tab.serverId, term.cols, term.rows)
      .then((termId) => {
        if (disposed) return window.vonk.terminalClose(termId)
        id = termId
      })
      .catch((e: Error) => term.writeln(`\r\n\x1b[31m${e.message}\x1b[0m`))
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
    if (active)
      requestAnimationFrame(() => {
        fitRef.current?.fit()
        termRef.current?.focus()
      })
  }, [active])

  return <div className="terminal" ref={ref} style={{ display: active ? 'block' : 'none' }} />
}
