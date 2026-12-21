import { Bot, History, Search, User } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import type { ActivityEntry } from '@shared/types'
import { locale, t } from '@shared/i18n'
import { CodeBlock, Empty, Segmented } from '../ui'

const STATUS: Record<ActivityEntry['status'], { label: () => string; tone: string }> = {
  ok: { label: () => t('Succeeded'), tone: 'ok' },
  error: { label: () => t('Error'), tone: 'danger' },
  denied: { label: () => t('Denied'), tone: 'warn' }
}

function when(iso: string): string {
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : d.toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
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
            <h1>{t('Activity')}</h1>
            <p className="muted small">{t('Everything you and connected agents have run (last 500).')}</p>
          </div>
          <div className="input-icon" style={{ width: 240 }}>
            <Search />
            <input className="input" placeholder={t('Search code, target…')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: t('All') },
              { value: 'mcp', label: t('Agents'), icon: <Bot /> },
              { value: 'app', label: t('Manual'), icon: <User /> }
            ]}
          />
        </div>
        <div className="card">
          {!shown.length ? (
            <Empty icon={<History />} title={entries.length ? t('No results') : t('No activity yet')}>
              {entries.length ? t('Adjust the filter or search term.') : t('Runs appear here as soon as you run something.')}
            </Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 130 }}>{t('Time')}</th>
                  <th style={{ width: 150 }}>{t('By')}</th>
                  <th>{t('Action')}</th>
                  <th>{t('Target')}</th>
                  <th style={{ width: 100 }}>{t('Status')}</th>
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
                          <span className="ellipsis">{e.source === 'mcp' ? e.client ?? 'agent' : t('You')}</span>
                        </span>
                      </td>
                      <td>
                        <span className="mono small">{e.action}</span>
                        {e.summary && <div className="subtle tiny ellipsis" style={{ maxWidth: 360 }}>{e.summary}</div>}
                      </td>
                      <td className="small">{e.targetLabel}</td>
                      <td>
                        <span className={`badge ${STATUS[e.status].tone}`}>{STATUS[e.status].label()}</span>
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
