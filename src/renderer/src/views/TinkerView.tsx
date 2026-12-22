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
import { locale, t, tn } from '@shared/i18n'
import { EnvDot, Empty, Kbd, MenuButton, MOD, Segmented, Split, Switch, useFeedback } from '../ui'

const starter = () => `${t('// {mod}+Enter runs the code; with a selection only that part.', { mod: MOD })}
${t('// The value of the last expression is shown.')}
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
    return [{ id: newId(), code: code ? JSON.parse(code) : starter(), targets: targets ? JSON.parse(targets) : [] }]
  } catch {
    return [{ id: newId(), code: starter(), targets: [] }]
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

  const tabTitle = (tb: TinkerTab) => {
    if (tb.title) return tb.title
    const s = tb.targets.map(siteOf).filter(Boolean) as Site[]
    if (!s.length) return t('New')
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

  // Ctrl/Cmd+T: nieuw tabblad. Ctrl/Cmd+R: uitvoeren (zoals Ctrl/Cmd+Enter, met de selectie als die er is).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 't') {
        e.preventDefault()
        e.stopPropagation()
        addTab()
      } else if (key === 'r') {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) runFromEditor()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const setRollback = async (v: boolean) => {
    if (enforced.length) return
    if (!v && defaultOn.length) {
      const ok = await feedback.confirm({
        title: t('Turn off rollback?'),
        message: t('Rollback is on by default for {sites}. Without rollback, database changes are actually committed.', {
          sites: defaultOn.map((s) => s.name).join(', ')
        }),
        confirmLabel: t('Turn off rollback'),
        danger: true
      })
      if (!ok) return
    }
    updateTab(tab.id, { rollback: v })
  }

  const runTab = async (selection?: string, startLine = 1) => {
    if (isRunning) return
    if (!targets.length) return feedback.toast(t('Choose a site to run on first.'), 'info')
    // Rechtstreeks uit de editor (die toont altijd het actieve tabblad): de state kan net een toetsaanslag achterlopen.
    const body = selection?.trim() ? selection : (editorRef.current?.editor.getValue() ?? tab.code)
    if (prodSites.length > 1 && !rollback) {
      const ok = await feedback.confirm({
        title: t('Run on {n} production sites?', { n: prodSites.length }),
        message: prodSites.map((s) => s.name).join(', '),
        confirmLabel: t('Run'),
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
            label: run!.results.length > 1 ? t('{n} sites', { n: run!.results.length }) : withEnv.label,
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

  /** Voert de selectie uit als die er is, anders de hele code van het tabblad. */
  const runFromEditor = () => {
    const editor = editorRef.current?.editor
    const sel = editor?.getSelection()
    const text = sel && !sel.isEmpty() ? editor?.getModel()?.getValueInRange(sel) : undefined
    runRef.current(text || undefined, sel && !sel.isEmpty() ? sel.startLineNumber : 1)
  }

  const onMount: OnMount = (editor, monaco) => {
    const marks = editor.createDecorationsCollection()
    editorRef.current = { editor, monaco, marks }
    editor.onDidChangeModelContent((e) => {
      if (!e.isFlush) marks.clear()
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, runFromEditor)
    editor.focus()
  }

  const noSites = !state.data.sites.length
  const canCompare = (run?.results.length ?? 0) > 1
  const schemaLabel = (() => {
    if (!schemaTarget) return null
    if (schemaLoading) return t('Loading schema…')
    if (schemaError) return t('No autocomplete')
    if (schema) return tn(schema.models.length, '{n} model', '{n} models')
    return null
  })()

  const onTabMouseDown = (e: MouseEvent, id: string) => {
    if (e.button === 1) {
      e.preventDefault()
      closeTab(id)
    }
  }

  return (
    <>
      <div className="tinker-tabs" role="tablist">
        {tabs.map((tb) => {
          const tSites = tb.targets.map(siteOf).filter(Boolean) as Site[]
          return (
            <div
              key={tb.id}
              role="tab"
              aria-selected={tb.id === tab.id}
              className={`tinker-tab ${tb.id === tab.id ? 'active' : ''}`}
              onClick={() => setActiveId(tb.id)}
              onMouseDown={(e) => onTabMouseDown(e, tb.id)}
              onDoubleClick={() => setRenaming(tb.id)}
              title={t('Double-click to rename')}
            >
              {tSites.length > 0 && <EnvDot env={tSites.some((s) => s.environment === 'production') ? 'production' : tSites[0].environment} />}
              {renaming === tb.id ? (
                <input
                  className="tab-rename"
                  autoFocus
                  defaultValue={tabTitle(tb)}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => (updateTab(tb.id, { title: e.target.value.trim() || undefined }), setRenaming(null))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setRenaming(null)
                  }}
                />
              ) : (
                <span className="ellipsis">
                  {tabTitle(tb)}
                  {tabNumbers.get(tb.id) ? <span className="tab-num"> {tabNumbers.get(tb.id)}</span> : null}
                </span>
              )}
              {running.has(tb.id) && <span className="spinner tiny" />}
              <button
                className="tab-close"
                title={t('Close')}
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(tb.id)
                }}
              >
                <X />
              </button>
            </div>
          )
        })}
        <button className="tab-add" title={t('New tab ({shortcut})', { shortcut: `${MOD}T` })} onClick={() => addTab()}>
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
        <button className="btn primary" disabled={isRunning} onClick={() => runTab()} title={t('Run ({shortcut})', { shortcut: `${MOD}↵ / ${MOD}R` })}>
          {isRunning ? <span className="spinner" /> : <Play />}
          {isRunning ? t('Running…') : t('Run')}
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
              ? t('Enforced for {sites}', { sites: enforced.map((s) => s.name).join(', ') })
              : t('Roll back all database changes afterwards')
          }
        />
        <Switch checked={queries} onChange={setQueries} label="Queries" title={t('Log executed SQL queries')} />
        <span className="spacer" />
        {schemaLabel && (
          <span className="subtle small schema-label" title={schemaError ?? t("Autocomplete based on the site's models")}>
            {schemaLoading && <span className="spinner tiny" />}
            {schemaLabel}
          </span>
        )}
        <MenuButton
          items={[
            { label: t('Save as script'), icon: <BookmarkPlus />, onSelect: () => props.onSaveSnippet(tab.code) },
            schemaTarget && { label: t('Refresh autocomplete'), icon: <RefreshCw />, onSelect: () => void refreshSchema() },
            { label: t('Clear editor'), icon: <Eraser />, onSelect: () => updateTab(tab.id, { code: '' }) }
          ]}
        />
      </div>
      {prodSites.length > 0 && (
        <div className={`env-banner ${rollback ? 'safe' : ''}`}>
          {rollback ? <ShieldCheck /> : <AlertTriangle />}
          <strong>{t('Production')}</strong>
          <span>
            {prodSites.map((s) => s.name).join(', ')}
            {rollback ? ` · ${t('rollback on, database changes are rolled back')}` : ''}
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
                    { value: 'sites', label: t('Per site') },
                    { value: 'compare', label: t('Compare') }
                  ]}
                />
              ) : (
                <strong className="small">{t('Result')}</strong>
              )}
              {run && (
                <span className="subtle small">
                  {run.partial ? `${t('selection')} · ` : ''}
                  {run.at.toLocaleTimeString(locale())}
                </span>
              )}
              <span className="spacer" />
              {run && (
                <button
                  className="btn sm ghost"
                  onClick={() => (setRuns(({ [tab.id]: _drop, ...r }) => r), editorRef.current?.marks.clear())}
                >
                  {t('Clear')}
                </button>
              )}
              <button
                className="btn sm ghost icon"
                title={layout === 'right' ? t('Results below the editor') : t('Results beside the editor')}
                onClick={() => setLayout(layout === 'right' ? 'bottom' : 'right')}
              >
                {layout === 'right' ? <PanelBottom /> : <PanelRight />}
              </button>
            </div>
            <div className="results">
              {isRunning && !run && (
                <div className="row subtle">
                  <span className="spinner" /> {tn(targets.length, 'Running on {n} site…', 'Running on {n} sites…')}
                </div>
              )}
              {!isRunning &&
                !run &&
                (noSites ? (
                  <Empty
                    icon={<TerminalIcon />}
                    title={t('No Laravel sites yet')}
                    actions={
                      <button className="btn primary" onClick={props.onGoServers}>
                        {t('Add site')}
                      </button>
                    }
                  >
                    {t('Add a server and the path to your Laravel project to run code.')}
                  </Empty>
                ) : (
                  <Empty icon={<Zap />} title={t('Ready to run')}>
                    {t('Choose a site and press')} <Kbd>{MOD}↵</Kbd>. {t('With multiple sites you can compare the results.')}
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
