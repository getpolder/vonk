import { Bot, History, Search, User } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import type { ActivityEntry } from '@shared/types'
import { CodeBlock, Empty, Segmented } from '../ui'

const STATUS: Record<ActivityEntry['status'], { label: string; tone: string }> = {
  ok: { label: 'Gelukt', tone: 'ok' },
  error: { label: 'Fout', tone: 'danger' },
  denied: { label: 'Geweigerd', tone: 'warn' }
}

function when(iso: string): string {
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : d.toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function ActivityView() {
  const [entries, setEntries] = useState<ActivityEntry[]>([])
  const [filter, setFilter] = useState<'all' | 'mcp' | 'app'>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    const load = () => void window.vonk.getActivity().then(setEntries)
    load()
    return window.vonk.on('state', load)
  }, [])

  const q = query.toLowerCase()
  const shown = entries.filter(
    (e) =>
      (filter === 'all' || e.source === filter) &&
      (!q || `${e.action} ${e.targetLabel} ${e.detail} ${e.client ?? ''}`.toLowerCase().includes(q))
  )

  return (
    <div className="page">
      <div className="page-inner" style={{ maxWidth: 1200 }}>
        <div className="page-header">
          <div className="grow">
            <h1>Activiteit</h1>
            <p className="muted small">Alles wat jij en gekoppelde agents hebben uitgevoerd (laatste 500).</p>
          </div>
          <div className="input-icon" style={{ width: 240 }}>
            <Search />
            <input className="input" placeholder="Zoeken in code, doel…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Alles' },
              { value: 'mcp', label: 'Agents', icon: <Bot /> },
              { value: 'app', label: 'Handmatig', icon: <User /> }
            ]}
          />
        </div>
        <div className="card">
          {!shown.length ? (
            <Empty icon={<History />} title={entries.length ? 'Geen resultaten' : 'Nog geen activiteit'}>
              {entries.length ? 'Pas de filter of zoekterm aan.' : 'Uitvoeringen verschijnen hier zodra je iets draait.'}
            </Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 130 }}>Tijd</th>
                  <th style={{ width: 150 }}>Door</th>
                  <th>Actie</th>
                  <th>Doel</th>
                  <th style={{ width: 100 }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="clickable" onClick={() => setOpen(open === e.id ? null : e.id)}>
                      <td className="subtle small mono">{when(e.at)}</td>
                      <td>
                        <span className="row small">
                          {e.source === 'mcp' ? <Bot size={14} className="subtle" /> : <User size={14} className="subtle" />}
                          <span className="ellipsis">{e.source === 'mcp' ? e.client ?? 'agent' : 'Jij'}</span>
                        </span>
                      </td>
                      <td>
                        <span className="mono small">{e.action}</span>
                        {e.summary && <div className="subtle tiny ellipsis" style={{ maxWidth: 360 }}>{e.summary}</div>}
                      </td>
                      <td className="small">{e.targetLabel}</td>
                      <td>
                        <span className={`badge ${STATUS[e.status].tone}`}>{STATUS[e.status].label}</span>
                      </td>
                    </tr>
                    {open === e.id && (
                      <tr className="activity-detail">
                        <td colSpan={5}>
                          <CodeBlock code={e.detail} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
