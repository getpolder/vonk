import Editor, { type OnMount } from '@monaco-editor/react'
import { useRef, useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import type { RunOutcome, Target, TinkerResult } from '@shared/types'
import { TargetPicker, TinkerOutcome } from '../components/common'
import { usePersistent } from '../state'

const STARTER = `// Cmd/Ctrl + Enter om uit te voeren. De laatste expressie wordt getoond.
User::query()->latest()->limit(5)->get(['id', 'name', 'email']);
`

export function TinkerView({ state, onSaveSnippet }: { state: StateSnapshot; onSaveSnippet: (body: string) => void }) {
  const [code, setCode] = usePersistent('tinker:code', STARTER)
  const [targets, setTargets] = usePersistent<Target[]>('tinker:targets', [])
  const [rollback, setRollback] = usePersistent('tinker:rollback', false)
  const [queries, setQueries] = usePersistent('tinker:queries', true)
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<RunOutcome<TinkerResult>[]>([])
  const runRef = useRef<(selection?: string) => void>(() => {})

  const validTargets = targets.filter((t) => t.siteId && state.data.sites.some((s) => s.id === t.siteId))
  const production = validTargets.some(
    (t) => state.data.sites.find((s) => s.id === t.siteId)?.environment === 'production'
  )

  const run = async (selection?: string) => {
    if (running || !validTargets.length) return
    const body = selection?.trim() ? selection : code
    if (production && !rollback && validTargets.length > 1 && !confirm('Je voert code uit op meerdere productiesites. Doorgaan?'))
      return
    setRunning(true)
    try {
      setResults(await window.vonk.runTinker(validTargets, body, { rollback, collectQueries: queries }))
    } finally {
      setRunning(false)
    }
  }
  runRef.current = (selection) => void run(selection)

  const onMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      const sel = editor.getSelection()
      const text = sel && !sel.isEmpty() ? editor.getModel()?.getValueInRange(sel) : undefined
      runRef.current(text || undefined)
    })
  }

  return (
    <div className="split">
      <div className="split-left">
        <div className="toolbar">
          <button className="primary" disabled={running || !validTargets.length} onClick={() => run()}>
            {running ? 'Bezig…' : `▶ Uitvoeren${validTargets.length > 1 ? ` (${validTargets.length})` : ''}`}
          </button>
          <label className="check" title="Alle databasewijzigingen worden na afloop teruggedraaid">
            <input type="checkbox" checked={rollback} onChange={(e) => setRollback(e.target.checked)} /> Rollback
          </label>
          <label className="check">
            <input type="checkbox" checked={queries} onChange={(e) => setQueries(e.target.checked)} /> Queries loggen
          </label>
          <span className="spacer" />
          <button onClick={() => onSaveSnippet(code)}>Opslaan als snippet</button>
        </div>
        <div className="editor">
          <Editor
            language="tinker"
            theme="vonk"
            value={code}
            onChange={(v) => setCode(v ?? '')}
            onMount={onMount}
            options={{ minimap: { enabled: false }, fontSize: 14, scrollBeyondLastLine: false, tabSize: 4, automaticLayout: true }}
          />
        </div>
      </div>
      <div className="split-right">
        <div className="panel">
          <h3>Sites</h3>
          <TargetPicker state={state} value={validTargets} onChange={setTargets} sitesOnly />
          {production && <div className="warn-text small">Let op: productie geselecteerd{rollback ? ' (rollback aan)' : ''}.</div>}
        </div>
        <div className="results">
          {!results.length && !running && <div className="muted pad">Resultaten verschijnen hier.</div>}
          {results.map((r, i) => (
            <TinkerOutcome key={i} outcome={r} />
          ))}
        </div>
      </div>
    </div>
  )
}
