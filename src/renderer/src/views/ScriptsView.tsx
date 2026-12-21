import Editor from '@monaco-editor/react'
import { Bot, ChevronDown, ChevronRight, Code2, Copy, FileCode2, Folder, Play, Plus, Search, SquareTerminal, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type DragEvent } from 'react'
import type { StateSnapshot } from '@shared/api'
import { applyParams, looksLikeShell, parseParams } from '@shared/params'
import type { ExecResult, RunOutcome, Snippet, Target, TinkerResult } from '@shared/types'
import { ParamsDialog } from '../components/ParamsDialog'
import { ExecResultCard, TinkerResultCard } from '../components/Results'
import { TargetSelect } from '../components/TargetSelect'
import { EDITOR_OPTIONS } from '../monaco'
import { usePersistent } from '../state'
import { useTheme } from '../theme'
import { t } from '@shared/i18n'
import { Empty, MenuButton, Segmented, Split, Switch, useFeedback } from '../ui'

export type SnippetDraft = Omit<Snippet, 'id'> & { id?: string }

export interface ScriptsRequest {
  nonce: number
  snippetId?: string
  draft?: SnippetDraft
}

const EMPTY: SnippetDraft = { name: '', kind: 'shell', body: '', description: '', mcpExposed: false }

function KindIcon({ kind }: { kind: Snippet['kind'] }) {
  return <span className={`kind-icon ${kind}`}>{kind === 'shell' ? <SquareTerminal /> : <Code2 />}</span>
}

export function ScriptsView({ state, request }: { state: StateSnapshot; request: ScriptsRequest | null }) {
  const { theme } = useTheme()
  const feedback = useFeedback()
  const snippets = state.data.snippets
  const [selectedId, setSelectedId] = usePersistent<string | null>('scripts:selected', snippets[0]?.id ?? null)
  const [draft, setDraft] = useState<SnippetDraft>(() => snippets.find((s) => s.id === selectedId) ?? snippets[0] ?? EMPTY)
  const [query, setQuery] = useState('')
  const [targets, setTargets] = usePersistent<Target[]>('scripts:targets', [])
  const [running, setRunning] = useState(false)
  const [shellResults, setShellResults] = useState<RunOutcome<ExecResult>[]>([])
  const [tinkerResults, setTinkerResults] = useState<RunOutcome<TinkerResult>[]>([])
  const [askParams, setAskParams] = useState(false)
  const params = parseParams(draft.body)
  const [collapsed, setCollapsed] = usePersistent<string[]>('scripts:collapsed', [])
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null)
  const [dropGroup, setDropGroup] = useState<string | null>(null)
  const paramsKey = `vonk:params:${draft.id ?? 'nieuw'}`

  const saved = snippets.find((s) => s.id === selectedId)
  const dirty = !saved ? !!(draft.name || draft.body) : JSON.stringify(saved) !== JSON.stringify({ ...saved, ...draft })

  const confirmDiscard = async () =>
    !dirty ||
    (await feedback.confirm({
      title: t('Discard changes?'),
      message: t('This script has unsaved changes.'),
      confirmLabel: t('Discard'),
      danger: true
    }))

  const open = async (s: Snippet | null, d: SnippetDraft = EMPTY) => {
    if (!(await confirmDiscard())) return
    setSelectedId(s?.id ?? null)
    setDraft(s ?? d)
    setShellResults([])
    setTinkerResults([])
  }

  useEffect(() => {
    if (!request) return
    if (request.draft) void open(null, request.draft)
    else if (request.snippetId) void open(snippets.find((s) => s.id === request.snippetId) ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce])

  const save = async () => {
    if (!draft.name.trim()) return feedback.toast(t('Give the script a name.'), 'error')
    const s = await window.vonk.saveSnippet({ ...draft, group: draft.group?.trim() || undefined })
    setSelectedId(s.id)
    setDraft(s)
    feedback.toast(t('Script saved'))
  }

  const remove = async () => {
    if (!saved) return
    const ok = await feedback.confirm({ title: t('Delete “{name}”?', { name: saved.name }), confirmLabel: t('Delete'), danger: true })
    if (!ok) return
    await window.vonk.deleteSnippet(saved.id)
    setSelectedId(null)
    setDraft(EMPTY)
  }

  const validTargets = targets.filter((t) =>
    t.siteId
      ? state.data.sites.some((s) => s.id === t.siteId)
      : draft.kind === 'shell' && state.data.servers.some((s) => s.id === t.serverId)
  )

  const run = async (values?: Record<string, string>) => {
    if (!validTargets.length) return feedback.toast(t('Choose where the script should run first.'), 'info')
    if (!draft.body.trim()) return
    if (params.length && !values) return setAskParams(true)
    let body = draft.body
    if (values) {
      try {
        body = applyParams(draft.body, draft.kind, values)
      } catch (e) {
        return feedback.toast((e as Error).message, 'error')
      }
      localStorage.setItem(paramsKey, JSON.stringify(values))
    }
    setAskParams(false)
    setRunning(true)
    setShellResults([])
    setTinkerResults([])
    try {
      if (draft.kind === 'shell') setShellResults(await window.vonk.runShell(validTargets, body))
      else setTinkerResults(await window.vonk.runTinker(validTargets, body, {}))
    } catch (e) {
      feedback.toast((e as Error).message, 'error')
    } finally {
      setRunning(false)
    }
  }

  // Cmd/Ctrl+S om op te slaan
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        if (dirty) void save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const q = query.toLowerCase()
  const list = snippets.filter(
    (s) => !q || s.name.toLowerCase().includes(q) || s.body.toLowerCase().includes(q) || (s.group ?? '').toLowerCase().includes(q)
  )

  // Groepen: alfabetisch, scripts zonder groep onderaan.
  const allGroups = useMemo(
    () => [...new Set(snippets.map((s) => s.group?.trim()).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b)),
    [snippets]
  )
  const grouped = useMemo(() => {
    const map = new Map<string, Snippet[]>()
    for (const sn of list) {
      const g = sn.group?.trim() || ''
      map.set(g, [...(map.get(g) ?? []), sn])
    }
    for (const items of map.values()) items.sort((a, b) => a.name.localeCompare(b.name))
    return [...map.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
  }, [list])
  const showGroups = allGroups.length > 0
  const isCollapsed = (g: string) => !q && collapsed.includes(g)
  const toggleGroup = (g: string) => setCollapsed((c) => (c.includes(g) ? c.filter((x) => x !== g) : [...c, g]))

  const moveToGroup = async (id: string, group: string) => {
    const sn = snippets.find((x) => x.id === id)
    if (!sn || (sn.group?.trim() || '') === group) return
    await window.vonk.saveSnippet({ ...sn, group: group || undefined })
    if (id === selectedId) setDraft((d) => ({ ...d, group: group || undefined }))
    feedback.toast(group ? t('“{name}” is now in {group}', { name: sn.name, group }) : t('“{name}” is now ungrouped', { name: sn.name }))
  }

  const renameGroup = async (from: string, to: string) => {
    to = to.trim()
    setRenamingGroup(null)
    if (!to || to === from) return
    for (const sn of snippets.filter((x) => x.group?.trim() === from)) await window.vonk.saveSnippet({ ...sn, group: to })
    if (draft.group?.trim() === from) setDraft((d) => ({ ...d, group: to }))
    setCollapsed((c) => c.map((x) => (x === from ? to : x)))
  }

  const dropProps = (g: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('application/x-vonk-script')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (dropGroup !== g) setDropGroup(g)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropGroup((d) => (d === g ? null : d))
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setDropGroup(null)
      const id = e.dataTransfer.getData('application/x-vonk-script')
      if (id) void moveToGroup(id, g)
    }
  })

  const renderItem = (sn: Snippet) => (
    <button
      key={sn.id}
      className={`list-item ${sn.id === selectedId ? 'active' : ''}`}
      onClick={() => sn.id !== selectedId && open(sn)}
      draggable={showGroups}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-vonk-script', sn.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={() => setDropGroup(null)}
    >
      <KindIcon kind={sn.kind} />
      <div className="grow">
        <div className="title ellipsis">{sn.name}</div>
        <div className="sub ellipsis">{sn.description || sn.body.split('\n')[0]}</div>
      </div>
      {sn.mcpExposed && <Bot size={14} className="subtle" aria-label={t('Available to agents')} />}
    </button>
  )
  const results = draft.kind === 'shell' ? shellResults.length : tinkerResults.length

  return (
    <div className="split">
      <aside className="master">
        <div className="master-head">
          <div className="input-icon grow">
            <Search />
            <input className="input sm" placeholder={t('Search scripts')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button className="btn sm icon" title={t('New script')} onClick={() => open(null)}>
            <Plus />
          </button>
        </div>
        <div className="master-list">
          {!showGroups && list.map(renderItem)}
          {showGroups &&
            grouped.map(([g, items]) => (
              <div key={g || '∅'} className={`script-group ${dropGroup === g ? 'drop' : ''}`} {...dropProps(g)}>
                <div className="script-group-head">
                  {renamingGroup === g && g ? (
                    <input
                      className="group-rename"
                      autoFocus
                      defaultValue={g}
                      onBlur={(e) => void renameGroup(g, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                        if (e.key === 'Escape') setRenamingGroup(null)
                      }}
                    />
                  ) : (
                    <button
                      className="group-toggle"
                      onClick={() => toggleGroup(g)}
                      onDoubleClick={() => g && setRenamingGroup(g)}
                      title={g ? t('Click to collapse, double-click to rename') : undefined}
                    >
                      <ChevronRight className={isCollapsed(g) ? '' : 'open'} />
                      <span className="ellipsis">{g || t('Ungrouped')}</span>
                      <span className="group-count">{items.length}</span>
                    </button>
                  )}
                  <button
                    className="group-add"
                    title={g ? t('New script in {group}', { group: g }) : t('New script')}
                    onClick={() => open(null, { ...EMPTY, group: g || undefined })}
                  >
                    <Plus />
                  </button>
                </div>
                {!isCollapsed(g) && items.map(renderItem)}
              </div>
            ))}
          {!list.length && <div className="subtle small" style={{ padding: 10 }}>{t('No scripts found.')}</div>}
        </div>
      </aside>

      <section className="grow" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ padding: '14px 18px 10px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <div className="row">
            <input
              className="title-input"
              placeholder={t('Script name')}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            {dirty && <span className="dirty-dot" title={t('Unsaved')} />}
            <label className="group-field" title={t('Group (folder) in the library')}>
              <Folder />
              <input
                list="script-groups"
                placeholder={t('No group')}
                value={draft.group ?? ''}
                onChange={(e) => setDraft({ ...draft, group: e.target.value || undefined })}
              />
              <ChevronDown className="chev" />
              <datalist id="script-groups">
                {allGroups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </label>
          </div>
          <input
            className="desc-input small"
            placeholder={t('Short description (also visible to agents)')}
            value={draft.description ?? ''}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </div>
        <div className="toolbar">
          <Segmented
            value={draft.kind}
            onChange={(kind) => setDraft({ ...draft, kind })}
            options={[
              { value: 'shell', label: 'Shell', icon: <SquareTerminal /> },
              { value: 'tinker', label: 'Tinker', icon: <Code2 /> }
            ]}
          />
          <Switch
            checked={draft.mcpExposed}
            onChange={(mcpExposed) => setDraft({ ...draft, mcpExposed })}
            label={t('Available to agents')}
            title={t("Agents may see and run this script via MCP (subject to the target's permissions)")}
          />
          <span className="spacer" />
          <button className="btn" disabled={!dirty} onClick={save}>
            {t('Save')}
          </button>
          <MenuButton
            items={[
              {
                label: t('Duplicate'),
                icon: <Copy />,
                disabled: !saved,
                onSelect: () => void open(null, { ...draft, id: undefined, name: t('{name} (copy)', { name: draft.name }) })
              },
              'separator',
              { label: t('Delete'), icon: <Trash2 />, danger: true, disabled: !saved, onSelect: remove }
            ]}
          />
        </div>
        {draft.kind === 'tinker' && looksLikeShell(draft.body) && (
          <div className="callout warn kind-hint">
            <span className="grow">{t('This looks like a shell command, but the script is set to Tinker and will run as PHP.')}</span>
            <button type="button" className="btn" onClick={() => setDraft({ ...draft, kind: 'shell' })}>
              {t('Convert to Shell')}
            </button>
          </div>
        )}
        <Split
          storageKey="scripts"
          vertical
          initial={0.5}
          first={
            <div className="editor-host">
              <Editor
                language={draft.kind === 'shell' ? 'shell' : 'tinker'}
                theme={theme === 'dark' ? 'vonk-dark' : 'vonk-light'}
                value={draft.body}
                onChange={(v) => setDraft({ ...draft, body: v ?? '' })}
                options={EDITOR_OPTIONS}
              />
            </div>
          }
          second={
            <div className="results-pane">
              <div className="toolbar sub">
                <span className="small muted">{t('Run on')}</span>
                <TargetSelect state={state} value={validTargets} onChange={setTargets} sitesOnly={draft.kind === 'tinker'} />
                <button className="btn primary" disabled={running || !draft.body.trim()} onClick={() => void run()}>
                  {running ? <span className="spinner" /> : <Play />}
                  {running ? t('Running…') : params.length ? t('Run…') : t('Run')}
                </button>
                <span className="spacer" />
                {params.length > 0 && (
                  <span className="subtle small" style={{ fontFamily: "var(--mono)" }} title={t('Parameters are asked for when running')}>
                    {params.map((p) => `{{${p.name}}}`).join(' ')}
                  </span>
                )}
                {!params.length && (
                  <span className="subtle small" title={t('Use {{name}}, {{name:int}} or {{name=default}} for parameters')}>
                    {draft.kind === 'shell' ? t('Server: home directory · site: project directory') : t('Runs inside the Laravel app')}
                  </span>
                )}
              </div>
              <div className="results">
                {!results && !running && (
                  <Empty icon={<FileCode2 />} title={t('Not run yet')}>
                    {t('Choose one or more targets; the script runs on all of them at once.')}
                  </Empty>
                )}
                {shellResults.map((r, i) => (
                  <ExecResultCard key={i} outcome={r} />
                ))}
                {tinkerResults.map((r, i) => (
                  <TinkerResultCard key={i} outcome={r} />
                ))}
              </div>
            </div>
          }
        />
      </section>
      {askParams && (
        <ParamsDialog
          scriptName={draft.name}
          params={params}
          initial={(() => {
            try {
              return JSON.parse(localStorage.getItem(paramsKey) ?? '{}')
            } catch {
              return {}
            }
          })()}
          onRun={(v) => void run(v)}
          onClose={() => setAskParams(false)}
        />
      )}
    </div>
  )
}
