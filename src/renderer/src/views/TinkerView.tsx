import Editor, { type OnMount } from '@monaco-editor/react'
import {
  AlertTriangle,
  BookmarkPlus,
  Eraser,
  Lock,
  PanelBottom,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal as TerminalIcon,
  X,
  Zap
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { StateSnapshot } from '@shared/api'
import { rollbackPolicy, type RunOutcome, type Site, type Target, type TinkerResult } from '@shared/types'
import { setActiveSchema } from '../completion'
import { ComparePanel, TinkerResultCard } from '../components/Results'
import { TargetSelect } from '../components/TargetSelect'
import { EDITOR_OPTIONS } from '../monaco'
import { useSiteSchema } from '../schema'
import { usePersistent } from '../state'
import { useTheme } from '../theme'
import { EnvDot, Empty, Kbd, MenuButton, MOD, Segmented, Split, Switch, useFeedback } from '../ui'

const STARTER = `// ${MOD}+Enter voert uit; met een selectie alleen dat deel.
// De waarde van de laatste expressie wordt getoond.
User::query()->latest()->limit(5)->get(['id', 'name', 'email']);
`

export interface TinkerContext {
  label: string
  laravel: string | null
  php: string
}

/** Eén kladblok: eigen code, eigen doelen en eigen rollback-keuze. */
interface TinkerTab {
  id: string
  title?: string
  code: string
  targets: Target[]
  /** Expliciete keuze; undefined = volg het rollback-beleid van de sites. */
  rollback?: boolean
}

interface TabRun {
  results: RunOutcome<TinkerResult>[]
  at: Date
  partial: boolean
  lineOffset: number
}

type Ed = Parameters<OnMount>[0]
type Mon = Parameters<OnMount>[1]

const newId = () => Math.random().toString(36).slice(2, 10)

/** Eerste keer: de oude enkele editor (code + doelen) wordt het eerste tabblad. */
function initialTabs(): TinkerTab[] {
  try {
    const code = localStorage.getItem('vonk:tinker:code')
    const targets = localStorage.getItem('vonk:tinker:targets')
    return [{ id: newId(), code: code ? JSON.parse(code) : STARTER, targets: targets ? JSON.parse(targets) : [] }]
  } catch {
    return [{ id: newId(), code: STARTER, targets: [] }]
  }
}

export function TinkerView(props: {
  state: StateSnapshot
  /** Tinker openen op een site: activeert het tabblad van die site of maakt er een. */
  request?: { siteId: string; nonce: number } | null
  onSaveSnippet: (body: string) => void
  onGoServers: () => void
  /** Context van de laatste uitvoering voor de statusbalk. */
  onContext?: (ctx: TinkerContext | null) => void
}) {
  const { state } = props
  const { theme } = useTheme()
  const feedback = useFeedback()
  const [seed] = useState(initialTabs)
  const [tabs, setTabs] = usePersistent<TinkerTab[]>('tinker:tabs', seed)
  const [activeId, setActiveId] = usePersistent<string>('tinker:active', tabs[0]?.id ?? '')
  const [queries, setQueries] = usePersistent('tinker:queries', true)
  const [layout, setLayout] = usePersistent<'right' | 'bottom'>('tinker:layout', 'right')
  const [runs, setRuns] = useState<Record<string, TabRun>>({})
  const [running, setRunning] = useState<Set<string>>(new Set())
  const [view, setView] = useState<'sites' | 'compare'>('sites')
  const [renaming, setRenaming] = useState<string | null>(null)
  const runRef = useRef<(selection?: string, startLine?: number) => void>(() => {})
  const editorRef = useRef<{ editor: Ed; monaco: Mon; marks: ReturnType<Ed['createDecorationsCollection']> } | null>(null)

  const tab = tabs.find((t) => t.id === activeId) ?? tabs[0]
  const updateTab = (id: string, patch: Partial<TinkerTab>) =>
    setTabs((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)))

  const siteOf = (t: Target) => state.data.sites.find((s) => s.id === t.siteId)
  const targets = tab.targets.filter((t) => t.siteId && siteOf(t))
  const sites = targets.map((t) => siteOf(t)!)
  const prodSites = sites.filter((s) => s.environment === 'production')
  const enforced = sites.filter((s) => rollbackPolicy(s) === 'enforce')
  const defaultOn = sites.filter((s) => rollbackPolicy(s) !== 'off')
  const rollback = enforced.length > 0 ? true : (tab.rollback ?? defaultOn.length > 0)
  const run = runs[tab.id]
  const isRunning = running.has(tab.id)

  // Schema van de eerste site voor autocomplete.
  const schemaTarget = targets[0] ?? null
  const { schema, loading: schemaLoading, error: schemaError, refresh: refreshSchema } = useSiteSchema(schemaTarget)
  useEffect(() => setActiveSchema(schema), [schema])
  useEffect(() => () => setActiveSchema(null), [])

  const tabTitle = (t: TinkerTab) => {
    if (t.title) return t.title
    const s = t.targets.map(siteOf).filter(Boolean) as Site[]
    if (!s.length) return 'Nieuw'
    return s.length === 1 ? s[0].name : `${s[0].name} +${s.length - 1}`
  }
  // Tabbladen met dezelfde naam krijgen een volgnummer, zodat ze uit elkaar te houden zijn.
  const tabNumbers = useMemo(() => {
    const seen = new Map<string, number>()
    const totals = new Map<string, number>()
    for (const t of tabs) totals.set(tabTitle(t), (totals.get(tabTitle(t)) ?? 0) + 1)
    return new Map(
      tabs.map((t) => {
        const title = tabTitle(t)
        const n = (seen.get(title) ?? 0) + 1
        seen.set(title, n)
        return [t.id, (totals.get(title) ?? 0) > 1 ? n : 0]
      })
    )
  }, [tabs, state.data.sites]) // eslint-disable-line react-hooks/exhaustive-deps

  const addTab = (init: Partial<TinkerTab> = {}) => {
    const t: TinkerTab = { id: newId(), code: '', targets: tab?.targets ?? [], ...init }
    setTabs((all) => [...all, t])
    setActiveId(t.id)
    return t
  }

  const closeTab = (id: string) => {
    const idx = tabs.findIndex((t) => t.id === id)
    const rest = tabs.filter((t) => t.id !== id)
    editorRef.current?.monaco.editor.getModel(editorRef.current.monaco.Uri.parse(`file:///tinker-${id}.php`))?.dispose()
    setRuns(({ [id]: _drop, ...r }) => r)
    if (!rest.length) {
      const fresh = { id: newId(), code: '', targets: [] }
      setTabs([fresh])
      setActiveId(fresh.id)
      return
    }
    setTabs(rest)
    if (id === activeId) setActiveId(rest[Math.min(idx, rest.length - 1)].id)
  }

  // Tinker openen op een site vanuit elders in de app.
  useEffect(() => {
    if (!props.request) return
    const site = state.data.sites.find((s) => s.id === props.request!.siteId)
    if (!site) return
    const existing = tabs.find((t) => t.targets.length === 1 && t.targets[0].siteId === site.id)
    if (existing) setActiveId(existing.id)
    else addTab({ targets: [{ serverId: site.serverId, siteId: site.id }], code: '' })
  }, [props.request?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl/Cmd+T: nieuw tabblad.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault()
        e.stopPropagation()
        addTab()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const setRollback = async (v: boolean) => {
    if (enforced.length) return
    if (!v && defaultOn.length) {
      const ok = await feedback.confirm({
        title: 'Rollback uitzetten?',
        message: `Voor ${defaultOn.map((s) => s.name).join(', ')} staat rollback standaard aan. Zonder rollback worden databasewijzigingen echt doorgevoerd.`,
        confirmLabel: 'Rollback uitzetten',
        danger: true
      })
      if (!ok) return
    }
    updateTab(tab.id, { rollback: v })
  }

  const runTab = async (selection?: string, startLine = 1) => {
    if (isRunning) return
    if (!targets.length) return feedback.toast('Kies eerst een site om op uit te voeren.', 'info')
    const body = selection?.trim() ? selection : tab.code
    if (prodSites.length > 1 && !rollback) {
      const ok = await feedback.confirm({
        title: `Uitvoeren op ${prodSites.length} productiesites?`,
        message: prodSites.map((s) => s.name).join(', '),
        confirmLabel: 'Uitvoeren',
        danger: true
      })
      if (!ok) return
    }
    const id = tab.id
    setRunning((r) => new Set(r).add(id))
    try {
      const partial = !!selection?.trim()
      const outcomes = await window.vonk.runTinker(targets, body, { rollback, collectQueries: queries })
      const lineOffset = partial ? startLine - 1 : 0
      setRuns((r) => ({ ...r, [id]: { results: outcomes, at: new Date(), partial, lineOffset } }))
      if (id === activeId) markLines(outcomes, lineOffset)
      if (outcomes.length < 2) setView('sites')
    } catch (e) {
      feedback.toast((e as Error).message, 'error')
    } finally {
      setRunning((r) => {
        const n = new Set(r)
        n.delete(id)
        return n
      })
    }
  }
  runRef.current = (selection, startLine) => void runTab(selection, startLine)

  // Statusbalk: omgeving van de laatste uitvoering in dit tabblad.
  useEffect(() => {
    const withEnv = run?.results.find((o) => o.result?.env)
    props.onContext?.(
      withEnv?.result?.env
        ? {
            label: run!.results.length > 1 ? `${run!.results.length} sites` : withEnv.label,
            laravel: withEnv.result.env.laravel,
            php: withEnv.result.env.php
          }
        : null
    )
  }, [run]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => props.onContext?.(null), []) // eslint-disable-line react-hooks/exhaustive-deps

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
        .map(([line, cls]) => ({ range: new ref.monaco.Range(line, 1, line, 1), options: { linesDecorationsClassName: cls } }))
    )
  }

  // Bij wisselen van tabblad de markeringen van dat tabblad terugzetten.
  useEffect(() => {
    const t = setTimeout(() => {
      editorRef.current?.marks.clear()
      if (run) markLines(run.results, run.lineOffset)
    }, 0)
    return () => clearTimeout(t)
  }, [tab.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const goToLine = (line: number) => {
    const ed = editorRef.current?.editor
    const model = ed?.getModel()
    if (!ed || !model || line > model.getLineCount()) return
    ed.revealLineInCenterIfOutsideViewport(line)
    ed.setPosition({ lineNumber: line, column: model.getLineMaxColumn(line) })
    ed.focus()
  }

  const onMount: OnMount = (editor, monaco) => {
    const marks = editor.createDecorationsCollection()
    editorRef.current = { editor, monaco, marks }
    editor.onDidChangeModelContent((e) => {
      if (!e.isFlush) marks.clear()
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      const sel = editor.getSelection()
      const text = sel && !sel.isEmpty() ? editor.getModel()?.getValueInRange(sel) : undefined
      runRef.current(text || undefined, sel && !sel.isEmpty() ? sel.startLineNumber : 1)
    })
    editor.focus()
  }

  const noSites = !state.data.sites.length
  const canCompare = (run?.results.length ?? 0) > 1
  const schemaLabel = useMemo(() => {
    if (!schemaTarget) return null
    if (schemaLoading) return 'Schema laden…'
    if (schemaError) return 'Geen autocomplete'
    if (schema) return `${schema.models.length} modellen`
    return null
  }, [schemaTarget, schemaLoading, schemaError, schema])

  const onTabMouseDown = (e: MouseEvent, id: string) => {
    if (e.button === 1) {
      e.preventDefault()
      closeTab(id)
    }
  }

  return (
    <>
      <div className="tinker-tabs" role="tablist">
        {tabs.map((t) => {
          const tSites = t.targets.map(siteOf).filter(Boolean) as Site[]
          return (
            <div
              key={t.id}
              role="tab"
              aria-selected={t.id === tab.id}
              className={`tinker-tab ${t.id === tab.id ? 'active' : ''}`}
              onClick={() => setActiveId(t.id)}
              onMouseDown={(e) => onTabMouseDown(e, t.id)}
              onDoubleClick={() => setRenaming(t.id)}
              title="Dubbelklik om te hernoemen"
            >
              {tSites.length > 0 && <EnvDot env={tSites.some((s) => s.environment === 'production') ? 'production' : tSites[0].environment} />}
              {renaming === t.id ? (
                <input
                  className="tab-rename"
                  autoFocus
                  defaultValue={tabTitle(t)}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => (updateTab(t.id, { title: e.target.value.trim() || undefined }), setRenaming(null))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setRenaming(null)
                  }}
                />
              ) : (
                <span className="ellipsis">
                  {tabTitle(t)}
                  {tabNumbers.get(t.id) ? <span className="tab-num"> {tabNumbers.get(t.id)}</span> : null}
                </span>
              )}
              {running.has(t.id) && <span className="spinner tiny" />}
              <button
                className="tab-close"
                title="Sluiten"
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(t.id)
                }}
              >
                <X />
              </button>
            </div>
          )
        })}
        <button className="tab-add" title={`Nieuw tabblad (${MOD}T)`} onClick={() => addTab()}>
          <Plus />
        </button>
      </div>

      <div className="toolbar">
        <TargetSelect
          state={state}
          value={targets}
          onChange={(t) => updateTab(tab.id, { targets: t, rollback: undefined })}
          sitesOnly
        />
        <button className="btn primary" disabled={isRunning} onClick={() => runTab()} title={`Uitvoeren (${MOD}↵)`}>
          {isRunning ? <span className="spinner" /> : <Play />}
          {isRunning ? 'Bezig…' : 'Uitvoeren'}
        </button>
        <Switch
          checked={rollback}
          onChange={(v) => void setRollback(v)}
          disabled={enforced.length > 0}
          label={
            <>
              Rollback
              {enforced.length > 0 && <Lock />}
            </>
          }
          title={
            enforced.length
              ? `Afgedwongen voor ${enforced.map((s) => s.name).join(', ')}`
              : 'Draai alle databasewijzigingen na afloop terug'
          }
        />
        <Switch checked={queries} onChange={setQueries} label="Queries" title="Log uitgevoerde SQL-queries" />
        <span className="spacer" />
        {schemaLabel && (
          <span className="subtle small schema-label" title={schemaError ?? 'Autocomplete op basis van de modellen van de site'}>
            {schemaLoading && <span className="spinner tiny" />}
            {schemaLabel}
          </span>
        )}
        <MenuButton
          items={[
            { label: 'Opslaan als script', icon: <BookmarkPlus />, onSelect: () => props.onSaveSnippet(tab.code) },
            schemaTarget && { label: 'Autocomplete verversen', icon: <RefreshCw />, onSelect: () => void refreshSchema() },
            { label: 'Editor leegmaken', icon: <Eraser />, onSelect: () => updateTab(tab.id, { code: '' }) }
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
              path={`tinker-${tab.id}.php`}
              language="tinker"
              theme={theme === 'dark' ? 'vonk-dark' : 'vonk-light'}
              value={tab.code}
              onChange={(v) => updateTab(tab.id, { code: v ?? '' })}
              onMount={onMount}
              options={EDITOR_OPTIONS}
            />
          </div>
        }
        second={
          <div className="results-pane">
            <div className="results-head">
              {canCompare ? (
                <Segmented
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'sites', label: 'Per site' },
                    { value: 'compare', label: 'Vergelijken' }
                  ]}
                />
              ) : (
                <strong className="small">Resultaat</strong>
              )}
              {run && (
                <span className="subtle small">
                  {run.partial ? 'selectie · ' : ''}
                  {run.at.toLocaleTimeString('nl-NL')}
                </span>
              )}
              <span className="spacer" />
              {run && (
                <button
                  className="btn sm ghost"
                  onClick={() => (setRuns(({ [tab.id]: _drop, ...r }) => r), editorRef.current?.marks.clear())}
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
              {isRunning && !run && (
                <div className="row subtle">
                  <span className="spinner" /> Uitvoeren op {targets.length} site{targets.length > 1 ? 's' : ''}…
                </div>
              )}
              {!isRunning &&
                !run &&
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
                    Kies een site en druk op <Kbd>{MOD}↵</Kbd>. Met meerdere sites kun je de uitkomsten vergelijken.
                  </Empty>
                ))}
              {run && canCompare && view === 'compare' && <ComparePanel outcomes={run.results} />}
              {run &&
                (!canCompare || view === 'sites') &&
                run.results.map((r, i) => (
                  <TinkerResultCard
                    key={`${run.at.getTime()}-${i}`}
                    outcome={r}
                    lineOffset={run.lineOffset}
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
