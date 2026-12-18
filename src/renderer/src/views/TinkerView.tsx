import Editor, { type OnMount } from '@monaco-editor/react'
import {
  AlertTriangle,
  BookmarkPlus,
  Eraser,
  PanelBottom,
  PanelRight,
  Play,
  ShieldCheck,
  Terminal as TerminalIcon,
  Zap
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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

export interface TinkerContext {
  label: string
  laravel: string | null
  php: string
}

type Ed = Parameters<OnMount>[0]
type Mon = Parameters<OnMount>[1]

export function TinkerView(props: {
  state: StateSnapshot
  targets: Target[]
  onTargets: (t: Target[]) => void
  onSaveSnippet: (body: string) => void
  onGoServers: () => void
  /** Context van de laatste uitvoering voor de statusbalk. */
  onContext?: (ctx: TinkerContext | null) => void
}) {
  const { state } = props
  const { theme } = useTheme()
  const feedback = useFeedback()
  const [code, setCode] = usePersistent('tinker:code', STARTER)
  const [rollback, setRollback] = usePersistent('tinker:rollback', false)
  const [queries, setQueries] = usePersistent('tinker:queries', true)
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<RunOutcome<TinkerResult>[]>([])
  const [lastRun, setLastRun] = useState<{ at: Date; partial: boolean; lineOffset: number } | null>(null)
  const [layout, setLayout] = usePersistent<'right' | 'bottom'>('tinker:layout', 'right')
  const runRef = useRef<(selection?: string, startLine?: number) => void>(() => {})
  const editorRef = useRef<{ editor: Ed; monaco: Mon; marks: ReturnType<Ed['createDecorationsCollection']> } | null>(null)

  const targets = props.targets.filter((t) => t.siteId && state.data.sites.some((s) => s.id === t.siteId))
  const prodSites = targets
    .map((t) => state.data.sites.find((s) => s.id === t.siteId)!)
    .filter((s) => s.environment === 'production')

  const run = async (selection?: string, startLine = 1) => {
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
      const partial = !!selection?.trim()
      const outcomes = await window.vonk.runTinker(targets, body, { rollback, collectQueries: queries })
      setResults(outcomes)
      setLastRun({ at: new Date(), partial, lineOffset: partial ? startLine - 1 : 0 })
      markLines(outcomes, partial ? startLine - 1 : 0)
      const withEnv = outcomes.find((o) => o.result?.env)
      props.onContext?.(
        withEnv?.result?.env
          ? {
              label: outcomes.length > 1 ? `${outcomes.length} sites` : withEnv.label,
              laravel: withEnv.result.env.laravel,
              php: withEnv.result.env.php
            }
          : null
      )
    } catch (e) {
      feedback.toast((e as Error).message, 'error')
    } finally {
      setRunning(false)
    }
  }
  runRef.current = (selection, startLine) => void run(selection, startLine)

  /** Bolletjes in de editor bij regels die output gaven (zoals dumps en de returnwaarde). */
  const markLines = (outcomes: RunOutcome<TinkerResult>[], offset: number) => {
    const ref = editorRef.current
    if (!ref) return
    const lines = new Map<number, string>()
    for (const o of outcomes) {
      const r = o.result
      if (!r) continue
      for (const d of r.dumps ?? []) if (d.line) lines.set(d.line + offset, lines.get(d.line + offset) ?? 'vonk-line-out')
      if (r.resultLine && !r.returnIsDump && !r.exited && !r.error) lines.set(r.resultLine + offset, 'vonk-line-out vonk-line-ret')
      if (r.error?.line && r.error.file.includes("eval()'d code")) lines.set(r.error.line + offset, 'vonk-line-out vonk-line-err')
    }
    const max = ref.editor.getModel()?.getLineCount() ?? 0
    ref.marks.set(
      [...lines]
        .filter(([l]) => l >= 1 && l <= max)
        .map(([line, cls]) => ({
          range: new ref.monaco.Range(line, 1, line, 1),
          options: { linesDecorationsClassName: cls }
        }))
    )
  }

  const goToLine = (line: number) => {
    const ed = editorRef.current?.editor
    const model = ed?.getModel()
    if (!ed || !model || line > model.getLineCount()) return
    ed.revealLineInCenterIfOutsideViewport(line)
    ed.setPosition({ lineNumber: line, column: model.getLineMaxColumn(line) })
    ed.focus()
  }

  useEffect(() => () => props.onContext?.(null), []) // eslint-disable-line react-hooks/exhaustive-deps

  const onMount: OnMount = (editor, monaco) => {
    const marks = editor.createDecorationsCollection()
    editorRef.current = { editor, monaco, marks }
    editor.onDidChangeModelContent(() => marks.clear())
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      const sel = editor.getSelection()
      const text = sel && !sel.isEmpty() ? editor.getModel()?.getValueInRange(sel) : undefined
      runRef.current(text || undefined, sel && !sel.isEmpty() ? sel.startLineNumber : 1)
    })
    editor.focus()
  }

  const noSites = !state.data.sites.length

  return (
    <>
      <div className="toolbar">
        <TargetSelect state={state} value={targets} onChange={props.onTargets} sitesOnly />
        <button className="btn primary" disabled={running} onClick={() => run()} title={`Uitvoeren (${MOD}↵)`}>
          {running ? <span className="spinner" /> : <Play />}
          {running ? 'Bezig…' : 'Uitvoeren'}
        </button>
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
          <strong>Productie</strong>
          <span>
            {prodSites.map((s) => s.name).join(', ')}
            {rollback ? ' · rollback aan, databasewijzigingen worden teruggedraaid' : ''}
          </span>
        </div>
      )}
      <Split
        storageKey="tinker"
        vertical={layout === 'bottom'}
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
                <button
                  className="btn sm ghost"
                  onClick={() => (setResults([]), setLastRun(null), editorRef.current?.marks.clear())}
                >
                  Wissen
                </button>
              )}
              <button
                className="btn sm ghost icon"
                title={layout === 'right' ? 'Resultaten onder de editor' : 'Resultaten naast de editor'}
                onClick={() => setLayout(layout === 'right' ? 'bottom' : 'right')}
              >
                {layout === 'right' ? <PanelBottom /> : <PanelRight />}
              </button>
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
                <TinkerResultCard
                  key={`${lastRun?.at.getTime()}-${i}`}
                  outcome={r}
                  lineOffset={lastRun?.lineOffset ?? 0}
                  onLine={goToLine}
                />
              ))}
            </div>
          </div>
        }
      />
    </>
  )
}
