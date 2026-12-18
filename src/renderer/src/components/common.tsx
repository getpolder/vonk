import { useEffect, useState, type ReactNode } from 'react'
import type { StateSnapshot } from '@shared/api'
import type { ApprovalRequest, ExecResult, RunOutcome, Target, TinkerResult } from '@shared/types'
import { ENV_COLORS, groupedTargets, targetKey } from '../state'

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal ${props.wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="ghost" onClick={props.onClose}>
            ✕
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
      </div>
    </div>
  )
}

export function Field(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  )
}

export function EnvBadge({ env }: { env: keyof typeof ENV_COLORS }) {
  return (
    <span className="badge" style={{ color: ENV_COLORS[env], borderColor: ENV_COLORS[env] }}>
      {env}
    </span>
  )
}

/** Meervoudige selectie van servers en/of sites. */
export function TargetPicker(props: {
  state: StateSnapshot
  value: Target[]
  onChange: (t: Target[]) => void
  sitesOnly?: boolean
}) {
  const selected = new Set(props.value.map(targetKey))
  const toggle = (t: Target) => {
    const key = targetKey(t)
    props.onChange(selected.has(key) ? props.value.filter((v) => targetKey(v) !== key) : [...props.value, t])
  }
  const groups = groupedTargets(props.state).filter((g) => !props.sitesOnly || g.sites.length)
  if (!groups.length)
    return <div className="muted small">Nog geen {props.sitesOnly ? 'sites' : 'servers'} – voeg ze toe onder Servers.</div>
  return (
    <div className="target-picker">
      {groups.map(({ server, sites }) => (
        <div key={server.id} className="target-group">
          {props.sitesOnly || server.id === 'local' ? (
            <div className="target-server muted">{server.name}</div>
          ) : (
            <label className="target-server">
              <input
                type="checkbox"
                checked={selected.has(targetKey({ serverId: server.id }))}
                onChange={() => toggle({ serverId: server.id })}
              />
              {server.name}
            </label>
          )}
          {sites.map((site) => (
            <label key={site.id} className="target-site">
              <input
                type="checkbox"
                checked={selected.has(targetKey({ serverId: site.serverId, siteId: site.id }))}
                onChange={() => toggle({ serverId: site.serverId, siteId: site.id })}
              />
              {site.name}
              <EnvBadge env={site.environment} />
            </label>
          ))}
        </div>
      ))}
    </div>
  )
}

export function ExecOutcome({ outcome }: { outcome: RunOutcome<ExecResult> }) {
  const r = outcome.result
  const ok = outcome.ok && r?.exitCode === 0
  return (
    <div className={`result-card ${ok ? 'ok' : 'fail'}`}>
      <div className="result-head">
        <strong>{outcome.label}</strong>
        <span className="muted small">
          {r ? `exit ${r.exitCode ?? '–'} · ${r.durationMs} ms` : 'mislukt'}
        </span>
      </div>
      {outcome.error && <pre className="out error">{outcome.error}</pre>}
      {r?.stdout && <pre className="out">{r.stdout}</pre>}
      {r?.stderr && <pre className="out error">{r.stderr}</pre>}
      {r && !r.stdout && !r.stderr && <div className="muted small pad">(geen output)</div>}
    </div>
  )
}

type TinkerTab = 'dump' | 'json' | 'output' | 'queries'

export function TinkerOutcome({ outcome }: { outcome: RunOutcome<TinkerResult> }) {
  const r = outcome.result
  const [tab, setTab] = useState<TinkerTab>('dump')
  const ok = outcome.ok && r?.ok
  const tabs: [TinkerTab, string, boolean][] = r
    ? [
        ['dump', 'Resultaat', true],
        ['json', 'JSON', r.json !== null && r.json !== undefined],
        ['output', 'Output', !!r.output],
        ['queries', `Queries (${r.queries.length})`, r.queries.length > 0]
      ]
    : []
  return (
    <div className={`result-card ${ok ? 'ok' : 'fail'}`}>
      <div className="result-head">
        <strong>{outcome.label}</strong>
        {r && (
          <span className="muted small">
            {r.type && <code>{r.type}</code>} · {r.durationMs} ms · {r.memoryPeakMb} MB
            {r.rolledBack && <span className="badge warn">teruggedraaid</span>}
          </span>
        )}
      </div>
      {outcome.error && <pre className="out error">{outcome.error}</pre>}
      {r?.error && (
        <div className="out error">
          <strong>{r.error.class}</strong>: {r.error.message}
          {r.error.file && (
            <div className="muted small">
              {r.error.file}:{r.error.line}
            </div>
          )}
          {r.error.trace && (
            <details>
              <summary>Stack trace</summary>
              <pre>{r.error.trace}</pre>
            </details>
          )}
          {r.raw && (
            <details>
              <summary>Ruwe output</summary>
              <pre>{r.raw.stdout}</pre>
            </details>
          )}
        </div>
      )}
      {r && !r.error && (
        <>
          <div className="tabs small">
            {tabs
              .filter(([, , show]) => show)
              .map(([id, label]) => (
                <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
          </div>
          {tab === 'dump' && <pre className="out">{r.dump}</pre>}
          {tab === 'json' && <pre className="out">{JSON.stringify(r.json, null, 2)}</pre>}
          {tab === 'output' && <pre className="out">{r.output}</pre>}
          {tab === 'queries' && (
            <div className="queries">
              {r.queries.map((q, i) => (
                <div key={i} className="query">
                  <code>{q.sql}</code>
                  <span className="muted small">
                    {q.timeMs} ms{q.bindings.length ? ` · ${JSON.stringify(q.bindings)}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {r?.error && r.output && <pre className="out">{r.output}</pre>}
    </div>
  )
}

/** Dialoog waarin de gebruiker een MCP-actie goed- of afkeurt. */
export function ApprovalDialog() {
  const [queue, setQueue] = useState<ApprovalRequest[]>([])
  useEffect(() => window.vonk.on('approval', (req) => setQueue((q) => [...q, req])), [])
  const current = queue[0]
  if (!current) return null
  const respond = (ok: boolean) => {
    window.vonk.respondApproval(current.id, ok)
    setQueue((q) => q.slice(1))
  }
  const prod = current.environment?.includes('production')
  return (
    <div className="modal-backdrop">
      <div className={`modal approval ${prod ? 'danger' : ''}`}>
        <div className="modal-head">
          <h2>Agent vraagt om akkoord</h2>
          {queue.length > 1 && <span className="muted small">nog {queue.length - 1} in de wachtrij</span>}
        </div>
        <div className="modal-body">
          <p>
            <strong>{current.client}</strong> wil <strong>{current.action}</strong> uitvoeren op{' '}
            <strong>{current.targetLabel}</strong>
            {current.environment && (
              <>
                {' '}
                (<span className={prod ? 'danger-text' : ''}>{current.environment}</span>)
              </>
            )}
            .
          </p>
          <pre className="out code">{current.body}</pre>
          <div className="row end">
            <button className="danger" onClick={() => respond(false)}>
              Afwijzen
            </button>
            <button className="primary" onClick={() => respond(true)} autoFocus={!prod}>
              Toestaan
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
