import Editor, { type OnMount } from '@monaco-editor/react'
import { AlertTriangle, BookmarkPlus, Eraser, Play, ShieldCheck, Terminal as TerminalIcon, Zap } from 'lucide-react'
import { useRef, useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import type { RunOutcome, Target, TinkerResult } from '@shared/types'
import { TargetSelect } from '../components/TargetSelect'
import { TinkerResultCard } from '../components/Results'
import { EDITOR_OPTIONS } from '../monaco'
import { usePersistent } from '../state'
import { useTheme } from '../theme'
import { Empty, Kbd, MenuButton, MOD, Split, Switch, useFeedback } from '../ui'

const STARTER = `// ${MOD}+Enter voert uit; met een selectie alleen dat deel.
// De waarde van de laatste expressie wordt getoond.
User::query()->latest()->limit(5)->get(['id', 'name', 'email']);
`

export function TinkerView(props: {
  state: StateSnapshot
  targets: Target[]
  onTargets: (t: Target[]) => void
  onSaveSnippet: (body: string) => void
  onGoServers: () => void
}) {
  const { state } = props
  const { theme } = useTheme()
  const feedback = useFeedback()
  const [code, setCode] = usePersistent('tinker:code', STARTER)
  const [rollback, setRollback] = usePersistent('tinker:rollback', false)
  const [queries, setQueries] = usePersistent('tinker:queries', true)
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<RunOutcome<TinkerResult>[]>([])
  const [lastRun, setLastRun] = useState<{ at: Date; partial: boolean } | null>(null)
  const runRef = useRef<(selection?: string) => void>(() => {})

  const targets = props.targets.filter((t) => t.siteId && state.data.sites.some((s) => s.id === t.siteId))
  const prodSites = targets
    .map((t) => state.data.sites.find((s) => s.id === t.siteId)!)
    .filter((s) => s.environment === 'production')

  const run = async (selection?: string) => {
    if (running) return
    if (!targets.length) return feedback.toast('Kies eerst een site om op uit te voeren.', 'info')
    const body = selection?.trim() ? selection : code
    if (prodSites.length > 1 && !rollback) {
      const ok = await feedback.confirm({
        title: `Uitvoeren op ${prodSites.length} productiesites?`,
        message: prodSites.map((s) => s.name).join(', '),
        confirmLabel: 'Uitvoeren',
        danger: true
      })
      if (!ok) return
    }
    setRunning(true)
    try {
      setResults(await window.vonk.runTinker(targets, body, { rollback, collectQueries: queries }))
      setLastRun({ at: new Date(), partial: !!selection?.trim() })
    } catch (e) {
      feedback.toast((e as Error).message, 'error')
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
    editor.focus()
  }

  const noSites = !state.data.sites.length

  return (
    <>
      <div className="toolbar">
        <TargetSelect state={state} value={targets} onChange={props.onTargets} sitesOnly />
        <button className="btn primary" disabled={running} onClick={() => run()}>
          {running ? <span className="spinner" /> : <Play />}
          {running ? 'Bezig…' : 'Uitvoeren'}
          {!running && <Kbd>{MOD}↵</Kbd>}
        </button>
        <div className="divider" />
        <Switch
          checked={rollback}
          onChange={setRollback}
          label="Rollback"
          title="Draai alle databasewijzigingen na afloop terug"
        />
        <Switch checked={queries} onChange={setQueries} label="Queries" title="Log uitgevoerde SQL-queries" />
        <span className="spacer" />
        <MenuButton
          items={[
            { label: 'Opslaan als script', icon: <BookmarkPlus />, onSelect: () => props.onSaveSnippet(code) },
            { label: 'Editor leegmaken', icon: <Eraser />, onSelect: () => setCode('') }
          ]}
        />
      </div>
      {prodSites.length > 0 && (
        <div className={`env-banner ${rollback ? 'safe' : ''}`}>
          {rollback ? <ShieldCheck /> : <AlertTriangle />}
          {rollback
            ? `Productie (${prodSites.map((s) => s.name).join(', ')}) – rollback staat aan, databasewijzigingen worden teruggedraaid.`
            : `Je werkt op productie: ${prodSites.map((s) => s.name).join(', ')}`}
        </div>
      )}
      <Split
        storageKey="tinker"
        initial={0.55}
        first={
          <div className="editor-host">
            <Editor
              language="tinker"
              theme={theme === 'dark' ? 'vonk-dark' : 'vonk-light'}
              value={code}
              onChange={(v) => setCode(v ?? '')}
              onMount={onMount}
              options={EDITOR_OPTIONS}
            />
          </div>
        }
        second={
          <div className="results-pane">
            <div className="results-head">
              <strong className="small">Resultaat</strong>
              {lastRun && (
                <span className="subtle small">
                  {lastRun.partial ? 'selectie · ' : ''}
                  {lastRun.at.toLocaleTimeString('nl-NL')}
                </span>
              )}
              <span className="spacer" />
              {results.length > 0 && (
                <button className="btn sm ghost" onClick={() => (setResults([]), setLastRun(null))}>
                  Wissen
                </button>
              )}
            </div>
            <div className="results">
              {running && !results.length && (
                <div className="row subtle" style={{ padding: 4 }}>
                  <span className="spinner" /> Uitvoeren op {targets.length} site{targets.length > 1 ? 's' : ''}…
                </div>
              )}
              {!running && !results.length &&
                (noSites ? (
                  <Empty
                    icon={<TerminalIcon />}
                    title="Nog geen Laravel-sites"
                    actions={
                      <button className="btn primary" onClick={props.onGoServers}>
                        Site toevoegen
                      </button>
                    }
                  >
                    Voeg een server en het pad naar je Laravel-project toe om code uit te voeren.
                  </Empty>
                ) : (
                  <Empty icon={<Zap />} title="Klaar om uit te voeren">
                    Kies een site en druk op <Kbd>{MOD}↵</Kbd>. Zet <strong>Rollback</strong> aan om veilig te
                    experimenteren.
                  </Empty>
                ))}
              {results.map((r, i) => (
                <TinkerResultCard key={`${lastRun?.at.getTime()}-${i}`} outcome={r} />
              ))}
            </div>
          </div>
        }
      />
    </>
  )
}
