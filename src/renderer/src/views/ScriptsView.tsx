import Editor from '@monaco-editor/react'
import { useEffect, useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import type { ExecResult, RunOutcome, Snippet, Target, TinkerResult } from '@shared/types'
import { ExecOutcome, TargetPicker, TinkerOutcome } from '../components/common'
import { usePersistent } from '../state'

type Draft = Omit<Snippet, 'id'> & { id?: string }

const EMPTY: Draft = { name: '', kind: 'shell', body: '', description: '', mcpExposed: false }

export function ScriptsView({ state, initialDraft }: { state: StateSnapshot; initialDraft?: Draft | null }) {
  const snippets = state.data.snippets
  const [selectedId, setSelectedId] = useState<string | null>(snippets[0]?.id ?? null)
  const [draft, setDraft] = useState<Draft>(snippets[0] ?? EMPTY)
  const [targets, setTargets] = usePersistent<Target[]>('scripts:targets', [])
  const [running, setRunning] = useState(false)
  const [shellResults, setShellResults] = useState<RunOutcome<ExecResult>[]>([])
  const [tinkerResults, setTinkerResults] = useState<RunOutcome<TinkerResult>[]>([])

  useEffect(() => {
    if (initialDraft) {
      setSelectedId(null)
      setDraft(initialDraft)
    }
  }, [initialDraft])

  const select = (s: Snippet) => {
    setSelectedId(s.id)
    setDraft(s)
  }

  const dirty = (() => {
    const saved = snippets.find((s) => s.id === selectedId)
    return !saved || JSON.stringify(saved) !== JSON.stringify(draft)
  })()

  const save = async () => {
    if (!draft.name.trim()) return alert('Geef het snippet een naam.')
    const saved = await window.vonk.saveSnippet(draft)
    setSelectedId(saved.id)
    setDraft(saved)
  }

  const remove = async () => {
    if (!selectedId || !confirm(`Snippet "${draft.name}" verwijderen?`)) return
    await window.vonk.deleteSnippet(selectedId)
    setSelectedId(null)
    setDraft(EMPTY)
  }

  const validTargets = targets.filter((t) =>
    t.siteId
      ? state.data.sites.some((s) => s.id === t.siteId)
      : draft.kind === 'shell' && state.data.servers.some((s) => s.id === t.serverId)
  )

  const run = async () => {
    if (!validTargets.length || !draft.body.trim()) return
    setRunning(true)
    setShellResults([])
    setTinkerResults([])
    try {
      if (draft.kind === 'shell') setShellResults(await window.vonk.runShell(validTargets, draft.body))
      else setTinkerResults(await window.vonk.runTinker(validTargets, draft.body, { collectQueries: false }))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="scripts">
      <div className="snippet-list">
        <button
          className="primary block"
          onClick={() => {
            setSelectedId(null)
            setDraft(EMPTY)
          }}
        >
          + Nieuw script
        </button>
        {snippets.map((s) => (
          <button key={s.id} className={`snippet-item ${s.id === selectedId ? 'active' : ''}`} onClick={() => select(s)}>
            <span className={`kind ${s.kind}`}>{s.kind === 'shell' ? '$' : 'php'}</span>
            <span className="grow ellipsis">{s.name}</span>
            {s.mcpExposed && <span className="badge" title="Beschikbaar voor agents via MCP">MCP</span>}
          </button>
        ))}
      </div>
      <div className="snippet-editor">
        <div className="toolbar wrap">
          <input
            className="grow name-input"
            placeholder="Naam"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </div>
        <div className="toolbar">
          <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Snippet['kind'] })}>
            <option value="shell">Shell</option>
            <option value="tinker">Tinker (PHP)</option>
          </select>
          <label className="check" title="Agents mogen dit script via MCP zien en uitvoeren">
            <input
              type="checkbox"
              checked={draft.mcpExposed}
              onChange={(e) => setDraft({ ...draft, mcpExposed: e.target.checked })}
            />{' '}
            MCP
          </label>
          <button onClick={save} disabled={!dirty}>
            Opslaan
          </button>
          {selectedId && (
            <button className="danger" onClick={remove}>
              Verwijderen
            </button>
          )}
        </div>
        <input
          className="description"
          placeholder="Omschrijving (ook zichtbaar voor agents)"
          value={draft.description ?? ''}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
        <div className="editor">
          <Editor
            language={draft.kind === 'shell' ? 'shell' : 'tinker'}
            theme="vonk"
            value={draft.body}
            onChange={(v) => setDraft({ ...draft, body: v ?? '' })}
            options={{ minimap: { enabled: false }, fontSize: 14, scrollBeyondLastLine: false, automaticLayout: true }}
          />
        </div>
      </div>
      <div className="split-right">
        <div className="panel">
          <div className="row">
            <h3 className="grow">Uitvoeren op</h3>
            <button className="primary" disabled={running || !validTargets.length || !draft.body.trim()} onClick={run}>
              {running ? 'Bezig…' : `▶ Uitvoeren (${validTargets.length})`}
            </button>
          </div>
          <TargetPicker state={state} value={validTargets} onChange={setTargets} sitesOnly={draft.kind === 'tinker'} />
          <div className="muted small">
            {draft.kind === 'shell'
              ? 'Op een server draait het in de home-map, op een site in de projectmap.'
              : 'Tinker-scripts draaien binnen de Laravel-app van elke site.'}
          </div>
        </div>
        <div className="results">
          {shellResults.map((r, i) => (
            <ExecOutcome key={i} outcome={r} />
          ))}
          {tinkerResults.map((r, i) => (
            <TinkerOutcome key={i} outcome={r} />
          ))}
        </div>
      </div>
    </div>
  )
}
