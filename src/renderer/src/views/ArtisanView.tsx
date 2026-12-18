import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { Eraser, Play, RefreshCw, Square, SquareChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { StateSnapshot } from '@shared/api'
import { artisanName, artisanSynopsis, isDestructiveArtisan, isReadOnlyArtisan } from '@shared/artisan'
import type { Site } from '@shared/types'
import { artisanSuggestions, useArtisanCommands } from '../artisan'
import { usePersistent } from '../state'
import { useTheme } from '../theme'
import { Empty, EnvDot, MenuButton, useFeedback } from '../ui'
import { TERMINAL_THEMES } from './TerminalView'

/** Snelle keuzes als er nog geen geschiedenis is. */
const COMMON = ['about', 'migrate:status', 'route:list', 'optimize:clear', 'queue:failed', 'schedule:list']
const MAX_HISTORY = 12

export interface ArtisanRequest {
  siteId: string
  command?: string
  nonce: number
}

export function ArtisanView({ state, request }: { state: StateSnapshot; request?: ArtisanRequest | null }) {
  const feedback = useFeedback()
  const { theme } = useTheme()
  const sites = state.data.sites
  const [siteId, setSiteId] = usePersistent<string>('artisan:site', sites[0]?.id ?? '')
  const [history, setHistory] = usePersistent<Record<string, string[]>>('artisan:history', {})
  const [input, setInput] = useState('')
  const [running, setRunning] = useState<{ runId: string; args: string; started: number } | null>(null)
  const [last, setLast] = useState<{ args: string; exitCode: number | null; durationMs: number } | null>(null)
  const [hasOutput, setHasOutput] = useState(false)
  const [sel, setSel] = useState(0)
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [historyIdx, setHistoryIdx] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<{ term: Terminal; fit: FitAddon } | null>(null)
  const runIdRef = useRef<string | null>(null)

  const site: Site | undefined = sites.find((s) => s.id === siteId) ?? sites[0]
  const target = useMemo(() => (site ? { serverId: site.serverId, siteId: site.id } : null), [site?.id, site?.serverId]) // eslint-disable-line react-hooks/exhaustive-deps
  const { commands, loading, error, refresh } = useArtisanCommands(target)
  const siteHistory = (site && history[site.id]) || []

  // Openen vanuit elders: site kiezen en eventueel een commando invullen.
  useEffect(() => {
    if (!request) return
    setSiteId(request.siteId)
    if (request.command !== undefined) setInput(request.command)
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [request?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  // Uitvoer in xterm: kleuren en tabellen van artisan blijven zo intact.
  useEffect(() => {
    if (!hostRef.current) return
    const term = new Terminal({
      fontFamily: "'SF Mono', 'JetBrains Mono', 'Cascadia Code', Menlo, Consolas, monospace",
      fontSize: 12.5,
      lineHeight: 1.25,
      convertEol: true,
      disableStdin: true,
      cursorBlink: false,
      cursorStyle: 'bar',
      cursorInactiveStyle: 'none',
      scrollback: 10000,
      theme: { ...TERMINAL_THEMES[theme], cursor: 'transparent' }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(hostRef.current)
    fit.fit()
    termRef.current = { term, fit }
    const ro = new ResizeObserver(() => {
      try {
        fit.fit()
      } catch {
        /* verborgen */
      }
    })
    ro.observe(hostRef.current)
    const off = window.vonk.on('artisan-data', (m) => m.runId === runIdRef.current && term.write(m.data))
    return () => {
      off()
      ro.disconnect()
      term.dispose()
      termRef.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = termRef.current?.term
    if (t) t.options.theme = { ...TERMINAL_THEMES[theme], cursor: 'transparent' }
  }, [theme])

  // Bij een andere site loopt een draaiend commando gewoon door; alleen de invoer leegmaken.
  useEffect(() => {
    setHistoryIdx(-1)
  }, [site?.id])

  const suggestions = useMemo(() => artisanSuggestions(input, commands), [input, commands])
  const current = commands.find((c) => c.name === artisanName(input))
  const showSuggest = suggestOpen && suggestions.length > 0 && !(suggestions.length === 1 && suggestions[0].value === input.trim())

  const accept = (i: number) => {
    const s = suggestions[i]
    if (!s) return
    const next = input.slice(0, s.replaceFrom) + s.value + (s.value.endsWith('=') ? '' : ' ')
    setInput(next)
    setSel(0)
    inputRef.current?.focus()
  }

  const run = async (raw = input) => {
    const args = raw.trim().replace(/^(php\s+)?artisan\s+/, '')
    if (!args || !site || !target) return
    if (running) return feedback.toast('Er draait al een commando. Stop het eerst.', 'info')
    const prodWrite = site.environment === 'production' && !isReadOnlyArtisan(args)
    const destructive = site.environment !== 'local' && isDestructiveArtisan(args)
    if (prodWrite || destructive) {
      const ok = await feedback.confirm({
        title: `Uitvoeren op ${site.name}?`,
        message: destructive ? (
          <>
            <code>php artisan {artisanName(args)}</code> gooit data weg of draait die terug op een{' '}
            <strong>{site.environment === 'production' ? 'productiesite' : `${site.environment}-site`}</strong>.
          </>
        ) : (
          <>
            Dit is een <strong>productiesite</strong> en <code>php artisan {artisanName(args)}</code> kan iets wijzigen.
          </>
        ),
        confirmLabel: 'Uitvoeren',
        danger: true
      })
      if (!ok) return
    }
    const runId = crypto.randomUUID()
    runIdRef.current = runId
    setSuggestOpen(false)
    setHistoryIdx(-1)
    setHistory((h) => ({ ...h, [site.id]: [args, ...(h[site.id] ?? []).filter((x) => x !== args)].slice(0, MAX_HISTORY) }))
    setRunning({ runId, args, started: Date.now() })
    const t = termRef.current?.term
    if (t) {
      if (hasOutput) t.write('\r\n')
      t.write(`\x1b[2m${new Date().toLocaleTimeString('nl-NL')}  ${site.name}\x1b[0m\r\n\x1b[1m$ php artisan ${args}\x1b[0m\r\n`)
      t.scrollToBottom()
    }
    setHasOutput(true)
    try {
      const r = await window.vonk.artisanRun(runId, target, args, t?.cols ?? 120)
      setLast({ args, exitCode: r.exitCode, durationMs: r.durationMs })
      const ok = r.exitCode === 0
      const secs = (r.durationMs / 1000).toFixed(r.durationMs < 10_000 ? 1 : 0)
      if (!r.stdout && !r.stderr && ok) t?.write('\x1b[2m(geen uitvoer)\x1b[0m\r\n')
      t?.write(
        ok
          ? `\x1b[32m✓\x1b[0m \x1b[2mklaar in ${secs}s\x1b[0m\r\n`
          : `\x1b[31m✗ ${r.exitCode === null ? 'afgebroken' : `exitcode ${r.exitCode}`}\x1b[0m \x1b[2mna ${secs}s\x1b[0m\r\n`
      )
    } catch (e) {
      t?.write(`\x1b[31m${(e as Error).message}\x1b[0m\r\n`)
      setLast({ args, exitCode: null, durationMs: 0 })
    } finally {
      setRunning(null)
      runIdRef.current = null
      setInput('')
      inputRef.current?.focus()
    }
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (showSuggest) {
      if (e.key === 'ArrowDown') return e.preventDefault(), setSel((s) => (s + 1) % suggestions.length)
      if (e.key === 'ArrowUp') return e.preventDefault(), setSel((s) => (s - 1 + suggestions.length) % suggestions.length)
      if (e.key === 'Tab') return e.preventDefault(), accept(sel)
      if (e.key === 'Enter' && suggestions[sel] && suggestions[sel].kind === 'command' && suggestions[sel].value !== input.trim()) {
        // Enter op een half getypte naam vult eerst aan; nog een keer Enter voert uit.
        return e.preventDefault(), accept(sel)
      }
      if (e.key === 'Escape') return e.preventDefault(), setSuggestOpen(false)
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      void run()
    } else if (e.key === 'ArrowUp' && siteHistory.length) {
      e.preventDefault()
      const i = Math.min(historyIdx + 1, siteHistory.length - 1)
      setHistoryIdx(i)
      setInput(siteHistory[i])
      setSuggestOpen(false)
    } else if (e.key === 'ArrowDown' && historyIdx >= 0) {
      e.preventDefault()
      const i = historyIdx - 1
      setHistoryIdx(i)
      setInput(i >= 0 ? siteHistory[i] : '')
    } else if (e.key === 'c' && e.ctrlKey && running) {
      e.preventDefault()
      window.vonk.artisanCancel(running.runId)
    }
  }

  const clear = () => {
    termRef.current?.term.clear()
    termRef.current?.term.reset()
    setHasOutput(false)
    setLast(null)
  }

  if (!sites.length)
    return (
      <div className="page">
        <Empty icon={<SquareChevronRight />} title="Nog geen sites">
          Voeg eerst een Laravel-site toe om artisan-commando's uit te voeren.
        </Empty>
      </div>
    )

  const chips = siteHistory.length ? siteHistory.slice(0, 8) : COMMON.filter((c) => !commands.length || commands.some((x) => x.name === c))

  return (
    <div className="artisan-view">
      <div className="toolbar">
        <div className="row" style={{ gap: 6 }}>
          {site && <EnvDot env={site.environment} />}
          <select className="input sm" value={site?.id ?? ''} onChange={(e) => setSiteId(e.target.value)} title="Site">
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="artisan-input">
          <span className="artisan-prefix">php artisan</span>
          <input
            ref={inputRef}
            autoFocus
            spellCheck={false}
            placeholder={loading && !commands.length ? 'Commando’s laden…' : 'migrate:status'}
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setSel(0)
              setSuggestOpen(true)
              setHistoryIdx(-1)
            }}
            onFocus={() => setSuggestOpen(true)}
            onBlur={() => setTimeout(() => setSuggestOpen(false), 120)}
            onKeyDown={onKey}
          />
          {showSuggest && (
            <div className="artisan-suggest" role="listbox">
              {suggestions.map((s, i) => (
                <button
                  key={s.value}
                  type="button"
                  role="option"
                  aria-selected={i === sel}
                  className={i === sel ? 'active' : ''}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => accept(i)}
                >
                  <span className="name">{s.label}</span>
                  <span className="detail ellipsis">{s.detail}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {running ? (
          <button className="btn" onClick={() => window.vonk.artisanCancel(running.runId)} title="Stoppen (Ctrl+C)">
            <Square /> Stoppen
          </button>
        ) : (
          <button className="btn primary" disabled={!input.trim()} onClick={() => void run()} title="Uitvoeren (Enter)">
            <Play /> Uitvoeren
          </button>
        )}
        <MenuButton
          items={[
            { label: 'Uitvoer wissen', icon: <Eraser />, onSelect: clear, disabled: !hasOutput },
            { label: `Commandolijst verversen${commands.length ? ` (${commands.length})` : ''}`, icon: <RefreshCw />, onSelect: () => void refresh() }
          ]}
        />
      </div>

      <div className="artisan-help">
        {current ? (
          <>
            <code className="synopsis">{artisanSynopsis(current)}</code>
            <span className="subtle ellipsis">{current.description}</span>
          </>
        ) : error ? (
          <span className="danger-text ellipsis" title={error}>
            Commandolijst niet geladen: {error}
          </span>
        ) : (
          <>
            <span className="subtle">{siteHistory.length ? 'Recent' : 'Veelgebruikt'}</span>
            {chips.map((c) => (
              <button key={c} className="chip" onClick={() => void run(c)} disabled={!!running} title={`php artisan ${c}`}>
                {c}
              </button>
            ))}
          </>
        )}
      </div>

      <div className="artisan-output">
        <div ref={hostRef} className="artisan-term" />
        {!hasOutput && (
          <div className="artisan-empty">
            <Empty icon={<SquareChevronRight />} title="Artisan op een site">
              Typ een commando; <kbd className="kbd">Tab</kbd> vult aan, <kbd className="kbd">↑</kbd> haalt eerdere commando’s terug.
              {site?.environment === 'production' && ' Op productie vraagt Vonk bevestiging voor commando’s die iets kunnen wijzigen.'}
            </Empty>
          </div>
        )}
      </div>

      <div className="log-foot subtle small">
        {running ? (
          <span className="row" style={{ gap: 6 }}>
            <span className="spinner tiny" /> php artisan {running.args}
          </span>
        ) : last ? (
          <span className={last.exitCode === 0 ? '' : 'danger-text'}>
            {last.exitCode === 0 ? 'Klaar' : last.exitCode === null ? 'Afgebroken' : `Exitcode ${last.exitCode}`} · {last.args} ·{' '}
            {(last.durationMs / 1000).toFixed(1)}s
          </span>
        ) : (
          <span>{site ? `${site.path}` : ''}</span>
        )}
        <span className="spacer" />
        {running && <span>Ctrl+C stopt</span>}
        {loading && <span className="row" style={{ gap: 6 }}><span className="spinner tiny" /> commando’s laden</span>}
      </div>
    </div>
  )
}
