import Editor from '@monaco-editor/react'
import { Bot, Code2, Copy, FileCode2, Play, Plus, Search, SquareTerminal, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { applyParams, parseParams } from '@shared/params'
import type { ExecResult, RunOutcome, Snippet, Target, TinkerResult } from '@shared/types'
import { ParamsDialog } from '../components/ParamsDialog'
import { ExecResultCard, TinkerResultCard } from '../components/Results'
import { TargetSelect } from '../components/TargetSelect'
import { EDITOR_OPTIONS } from '../monaco'
import { usePersistent } from '../state'
import { useTheme } from '../theme'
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
  const paramsKey = `vonk:params:${draft.id ?? 'nieuw'}`

  const saved = snippets.find((s) => s.id === selectedId)
  const dirty = !saved ? !!(draft.name || draft.body) : JSON.stringify(saved) !== JSON.stringify({ ...saved, ...draft })

  const confirmDiscard = async () =>
    !dirty ||
    (await feedback.confirm({
      title: 'Wijzigingen weggooien?',
      message: 'Dit script heeft niet-opgeslagen wijzigingen.',
      confirmLabel: 'Weggooien',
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
    if (!draft.name.trim()) return feedback.toast('Geef het script een naam.', 'error')
    const s = await window.vonk.saveSnippet(draft)
    setSelectedId(s.id)
    setDraft(s)
    feedback.toast('Script opgeslagen')
  }

  const remove = async () => {
    if (!saved) return
    const ok = await feedback.confirm({ title: `“${saved.name}” verwijderen?`, confirmLabel: 'Verwijderen', danger: true })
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
    if (!validTargets.length) return feedback.toast('Kies eerst waar het script moet draaien.', 'info')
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
  const list = snippets.filter((s) => !q || s.name.toLowerCase().includes(q) || s.body.toLowerCase().includes(q))
  const results = draft.kind === 'shell' ? shellResults.length : tinkerResults.length

  return (
    <div className="split">
      <aside className="master">
        <div className="master-head">
          <div className="input-icon grow">
            <Search />
            <input className="input sm" placeholder="Scripts zoeken" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button className="btn sm icon" title="Nieuw script" onClick={() => open(null)}>
            <Plus />
          </button>
        </div>
        <div className="master-list">
          {list.map((s) => (
            <button key={s.id} className={`list-item ${s.id === selectedId ? 'active' : ''}`} onClick={() => s.id !== selectedId && open(s)}>
              <KindIcon kind={s.kind} />
              <div className="grow">
                <div className="title ellipsis">{s.name}</div>
                <div className="sub ellipsis">{s.description || s.body.split('\n')[0]}</div>
              </div>
              {s.mcpExposed && <Bot size={14} className="subtle" aria-label="Beschikbaar voor agents" />}
            </button>
          ))}
          {!list.length && <div className="subtle small" style={{ padding: 10 }}>Geen scripts gevonden.</div>}
        </div>
      </aside>

      <section className="grow" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ padding: '14px 18px 10px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <div className="row">
            <input
              className="title-input"
              placeholder="Naam van het script"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            {dirty && <span className="dirty-dot" title="Niet opgeslagen" />}
          </div>
          <input
            className="desc-input small"
            placeholder="Korte omschrijving (ook zichtbaar voor agents)"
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
            label="Beschikbaar voor agents"
            title="Agents mogen dit script via MCP zien en uitvoeren (volgens de rechten van het doel)"
          />
          <span className="spacer" />
          <button className="btn" disabled={!dirty} onClick={save}>
            Opslaan
          </button>
          <MenuButton
            items={[
              {
                label: 'Dupliceren',
                icon: <Copy />,
                disabled: !saved,
                onSelect: () => void open(null, { ...draft, id: undefined, name: `${draft.name} (kopie)` })
              },
              'separator',
              { label: 'Verwijderen', icon: <Trash2 />, danger: true, disabled: !saved, onSelect: remove }
            ]}
          />
        </div>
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
                <span className="small muted">Uitvoeren op</span>
                <TargetSelect state={state} value={validTargets} onChange={setTargets} sitesOnly={draft.kind === 'tinker'} />
                <button className="btn primary" disabled={running || !draft.body.trim()} onClick={() => void run()}>
                  {running ? <span className="spinner" /> : <Play />}
                  {running ? 'Bezig…' : params.length ? 'Uitvoeren…' : 'Uitvoeren'}
                </button>
                <span className="spacer" />
                {params.length > 0 && (
                  <span className="subtle small" style={{ fontFamily: "var(--mono)" }} title="Parameters worden bij uitvoeren gevraagd">
                    {params.map((p) => `{{${p.name}}}`).join(' ')}
                  </span>
                )}
                {!params.length && (
                  <span className="subtle small" title="Gebruik {{naam}}, {{naam:int}} of {{naam=standaard}} voor parameters">
                    {draft.kind === 'shell' ? 'Server: home-map · site: projectmap' : 'Draait binnen de Laravel-app'}
                  </span>
                )}
              </div>
              <div className="results">
                {!results && !running && (
                  <Empty icon={<FileCode2 />} title="Nog niet uitgevoerd">
                    Kies één of meer doelen; het script draait overal tegelijk.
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
