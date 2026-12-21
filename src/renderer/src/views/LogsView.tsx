import { ArrowDownToLine, ChevronRight, Eraser, FileText, Pause, Play, RefreshCw, Search } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { StateSnapshot } from '@shared/api'
import type { LogFile, Site } from '@shared/types'
import { atLeast, parseLog, splitMessage, type LogEntry, type LogLevel } from '../logs'
import { usePersistent } from '../state'
import { t, tn } from '@shared/i18n'
import { Empty, EnvDot, MenuButton, Segmented, useFeedback } from '../ui'

const MAX_ENTRIES = 3000
const POLL_MS = 2000

type MinLevel = LogLevel | 'all'

const levelOptions = (): { value: MinLevel; label: string }[] => [
  { value: 'all', label: t('All') },
  { value: 'info', label: 'Info+' },
  { value: 'warning', label: 'Warning+' },
  { value: 'error', label: 'Error+' }
]

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} kB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function levelTone(level: LogEntry['level']): string {
  if (level === 'unknown') return ''
  if (['error', 'critical', 'alert', 'emergency'].includes(level)) return 'danger'
  if (level === 'warning') return 'warn'
  if (level === 'debug') return 'muted'
  return 'info'
}

export function LogsView({ state }: { state: StateSnapshot }) {
  const feedback = useFeedback()
  const sites = state.data.sites
  const [siteId, setSiteId] = usePersistent<string>('logs:site', sites[0]?.id ?? '')
  const [file, setFile] = usePersistent<string>('logs:file', 'laravel.log')
  const [minLevel, setMinLevel] = usePersistent<MinLevel>('logs:level', 'all')
  const [query, setQuery] = useState('')
  const [follow, setFollow] = useState(true)
  const [files, setFiles] = useState<LogFile[]>([])
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [size, setSize] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<Set<number>>(new Set())
  const offset = useRef(-1)
  const listRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [atBottom, setAtBottom] = useState(true)

  const site: Site | undefined = sites.find((s) => s.id === siteId) ?? sites[0]
  const target = site ? { serverId: site.serverId, siteId: site.id } : null

  // Bestanden ophalen bij wisselen van site.
  const loadFiles = async () => {
    if (!target) return
    try {
      const list = await window.vonk.logFiles(target)
      setFiles(list)
      if (list.length && !list.some((f) => f.name === file)) setFile(list.find((f) => f.name === 'laravel.log')?.name ?? list[0].name)
    } catch (e) {
      setFiles([])
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    void loadFiles()
  }, [site?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Opnieuw beginnen bij een ander bestand of een andere site.
  useEffect(() => {
    offset.current = -1
    setEntries([])
    setOpen(new Set())
    setSize(null)
    setError(null)
    stick.current = true
  }, [site?.id, file])

  const poll = async () => {
    if (!target || !file) return
    const chunk = await window.vonk.readLog(target, file, offset.current)
    setError(null)
    setSize(chunk.size)
    offset.current = chunk.next
    if (!chunk.data && !chunk.reset) return
    let text = chunk.data
    // Bij een start midden in het bestand is de eerste regel waarschijnlijk half.
    if (chunk.reset && chunk.start > 0) text = text.slice(text.indexOf('\n') + 1)
    setEntries((prev) => {
      const base = chunk.reset ? [] : prev.map((e, i) => (i === prev.length - 1 ? { ...e } : e))
      const next = parseLog(text, base)
      return next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next
    })
  }

  // Volgen: elke 2 seconden de nieuwe bytes ophalen (eerste keer altijd).
  useEffect(() => {
    if (!target || !file) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async (first: boolean) => {
      if (first) setLoading(true)
      try {
        await poll()
      } catch (e) {
        if (!stopped) setError((e as Error).message)
      } finally {
        if (first) setLoading(false)
      }
      if (!stopped && follow) timer = setTimeout(() => void tick(false), POLL_MS)
    }
    void tick(offset.current < 0)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [site?.id, file, follow]) // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase()
  const visible = useMemo(
    () =>
      entries.filter(
        (e) => atLeast(e.level, minLevel) && (!q || e.message.toLowerCase().includes(q) || e.detail.toLowerCase().includes(q))
      ),
    [entries, minLevel, q]
  )
  const counts = useMemo(() => {
    let errors = 0
    let warnings = 0
    for (const e of entries) {
      if (atLeast(e.level, 'error')) errors++
      else if (e.level === 'warning') warnings++
    }
    return { errors, warnings }
  }, [entries])

  // Onderaan blijven plakken zolang de gebruiker niet omhoog scrolt.
  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [visible])

  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  if (!sites.length)
    return (
      <div className="page">
        <Empty icon={<FileText />} title={t('No sites yet')}>
          {t('Add a Laravel site first to follow its logs.')}
        </Empty>
      </div>
    )

  return (
    <div className="logs-view">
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
        <select className="input sm mono-select" value={file} onChange={(e) => setFile(e.target.value)} title={t('Log file')}>
          {!files.some((f) => f.name === file) && <option value={file}>{file}</option>}
          {files.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name} · {formatSize(f.size)}
            </option>
          ))}
        </select>
        <Segmented value={minLevel} onChange={setMinLevel} options={levelOptions()} />
        <div className="input-icon" style={{ width: 220 }}>
          <Search />
          <input className="input sm" placeholder={t('Search logs')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <span className="spacer" />
        <button className={`btn sm ${follow ? '' : 'ghost'}`} onClick={() => setFollow(!follow)} title={follow ? t('Pause following') : t('Follow new lines')}>
          {follow ? <Pause /> : <Play />}
          {follow ? t('Pause') : t('Follow')}
        </button>
        <MenuButton
          items={[
            { label: t('Clear list'), icon: <Eraser />, onSelect: () => (setEntries([]), setOpen(new Set())) },
            {
              label: t('Reload'),
              icon: <RefreshCw />,
              onSelect: () => {
                offset.current = -1
                void loadFiles()
                void poll().catch((e) => feedback.toast((e as Error).message, 'error'))
              }
            }
          ]}
        />
      </div>

      <div
        className="log-list selectable"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
          if (stick.current !== atBottom) setAtBottom(stick.current)
        }}
      >
        {error && <div className="log-error">{error}</div>}
        {!error && loading && !entries.length && (
          <div className="row subtle" style={{ padding: 16 }}>
            <span className="spinner" /> {t('Loading log…')}
          </div>
        )}
        {!error && !loading && !visible.length && (
          <Empty icon={<FileText />} title={entries.length ? t('No matching lines') : t('No log lines yet')}>
            {entries.length
              ? t('Adjust the level or search term.')
              : follow
                ? t('New lines will appear here automatically.')
                : t('The file is empty.')}
          </Empty>
        )}
        {visible.map((e) => {
          const { text, context } = splitMessage(e.message)
          const extra = context || e.detail
          const isOpen = open.has(e.id)
          return (
            <Fragment key={e.id}>
              <div className={`log-row ${extra ? 'has-detail' : ''} ${isOpen ? 'open' : ''}`} onClick={() => extra && toggle(e.id)}>
                <span className="log-chevron">{extra && <ChevronRight />}</span>
                <span className="log-time">{e.time.replace('T', ' ').slice(0, 19)}</span>
                <span className={`log-level ${levelTone(e.level)}`}>{e.level === 'unknown' ? '—' : e.level}</span>
                <span className="log-msg">{q ? highlight(text, q) : text}</span>
              </div>
              {isOpen && extra && (
                <pre className="log-detail">
                  {context && `${context}\n`}
                  {e.detail}
                </pre>
              )}
            </Fragment>
          )
        })}
      </div>

      <div className="log-foot subtle small">
        <span>
          {visible.length === entries.length
            ? tn(entries.length, '{n} line', '{n} lines')
            : tn(entries.length, '{visible} of {n} line', '{visible} of {n} lines', { visible: visible.length })}
        </span>
        {counts.errors > 0 && <span className="danger-text">{tn(counts.errors, '{n} error', '{n} errors')}</span>}
        {counts.warnings > 0 && <span className="warn-text">{tn(counts.warnings, '{n} warning', '{n} warnings')}</span>}
        <span className="spacer" />
        {size !== null && <span>{formatSize(size)}</span>}
        {follow && <span className="live-dot">live</span>}
        {!atBottom && (
          <button
            className="btn sm ghost"
            onClick={() => {
              stick.current = true
              setAtBottom(true)
              listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
            }}
          >
            <ArrowDownToLine /> {t('Jump to bottom')}
          </button>
        )}
      </div>
    </div>
  )
}

function highlight(text: string, q: string) {
  const parts: ReactNode[] = []
  const lower = text.toLowerCase()
  let i = 0
  let at = lower.indexOf(q)
  while (at !== -1) {
    parts.push(text.slice(i, at), <mark key={at}>{text.slice(at, at + q.length)}</mark>)
    i = at + q.length
    at = lower.indexOf(q, i)
  }
  parts.push(text.slice(i))
  return parts
}
