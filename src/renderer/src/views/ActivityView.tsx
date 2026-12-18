import { useEffect, useState } from 'react'
import type { ActivityEntry } from '@shared/types'

export function ActivityView() {
  const [entries, setEntries] = useState<ActivityEntry[]>([])
  const [filter, setFilter] = useState<'all' | 'mcp' | 'app'>('all')
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    const load = () => void window.vonk.getActivity().then(setEntries)
    load()
    return window.vonk.on('state', load)
  }, [])

  const shown = entries.filter((e) => filter === 'all' || e.source === filter)

  return (
    <div className="page">
      <div className="toolbar">
        <h1 className="grow">Activiteit</h1>
        <div className="tabs">
          {(['all', 'mcp', 'app'] as const).map((f) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? 'Alles' : f === 'mcp' ? 'Agents (MCP)' : 'Jij'}
            </button>
          ))}
        </div>
      </div>
      {!shown.length && <div className="muted pad">Nog geen activiteit.</div>}
      <div className="activity">
        {shown.map((e) => (
          <div key={e.id} className={`activity-row ${e.status}`} onClick={() => setOpen(open === e.id ? null : e.id)}>
            <div className="row">
              <span className="muted small mono">{new Date(e.at).toLocaleString('nl-NL')}</span>
              <span className={`badge ${e.source}`}>{e.source === 'mcp' ? e.client ?? 'agent' : 'jij'}</span>
              <strong>{e.action}</strong>
              <span className="grow">{e.targetLabel}</span>
              <span className={`badge status-${e.status}`}>
                {e.status === 'ok' ? 'ok' : e.status === 'denied' ? 'geweigerd' : 'fout'}
              </span>
            </div>
            {e.summary && <div className="muted small">{e.summary}</div>}
            {open === e.id && <pre className="out">{e.detail}</pre>}
          </div>
        ))}
      </div>
    </div>
  )
}
