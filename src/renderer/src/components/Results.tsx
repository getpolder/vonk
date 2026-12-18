import { CheckCircle2, XCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { ExecResult, RunOutcome, TinkerResult } from '@shared/types'
import { CopyButton } from '../ui'

function ms(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`
}

function Head(props: { ok: boolean; label: string; children?: ReactNode; copy?: string }) {
  return (
    <div className="result-head">
      {props.ok ? <CheckCircle2 className="status ok" /> : <XCircle className="status fail" />}
      <strong className="ellipsis">{props.label}</strong>
      <span className="spacer" />
      <div className="result-meta">{props.children}</div>
      {props.copy !== undefined && <CopyButton text={props.copy} />}
    </div>
  )
}

export function ExecResultCard({ outcome }: { outcome: RunOutcome<ExecResult> }) {
  const r = outcome.result
  const ok = outcome.ok && r?.exitCode === 0
  return (
    <div className="result">
      <Head ok={ok} label={outcome.label} copy={r ? r.stdout + r.stderr : outcome.error}>
        {r && (
          <>
            <span>exit {r.exitCode ?? 'timeout'}</span>
            <span>{ms(r.durationMs)}</span>
          </>
        )}
      </Head>
      {outcome.error && <pre className="output error selectable">{outcome.error}</pre>}
      {r?.stdout && <pre className="output selectable">{r.stdout}</pre>}
      {r?.stderr && <pre className="output error selectable">{r.stderr}</pre>}
      {r && !r.stdout && !r.stderr && <div className="output empty">Geen output</div>}
    </div>
  )
}

type Tab = 'dump' | 'json' | 'output' | 'queries'

interface Block {
  line: number | null
  text: string
  type: string | null
}

/** Losse dumps en de returnwaarde, in volgorde van uitvoering. */
export function tinkerBlocks(r: TinkerResult, lineOffset = 0): Block[] {
  const at = (l: number | null | undefined) => (l ? l + lineOffset : null)
  const blocks: Block[] = (r.dumps ?? []).map((d) => ({ line: at(d.line), text: d.dump, type: d.type }))
  const hasDumps = blocks.length > 0
  const showReturn = !r.returnIsDump && !r.exited && r.dump !== null && !(hasDumps && r.type === 'null')
  if (showReturn) blocks.push({ line: at(r.resultLine), text: r.dump ?? '', type: r.type })
  return blocks
}

export function TinkerResultCard({
  outcome,
  lineOffset = 0,
  onLine
}: {
  outcome: RunOutcome<TinkerResult>
  lineOffset?: number
  onLine?: (line: number) => void
}) {
  const r = outcome.result
  const [tab, setTab] = useState<Tab>('dump')
  const ok = !!(outcome.ok && r?.ok)
  const hasJson = r && r.json !== null && r.json !== undefined && typeof r.json === 'object'

  const tabs: [Tab, string][] = r
    ? ([
        ['dump', 'Resultaat'],
        hasJson && ['json', 'JSON'],
        r.output && ['output', 'Output'],
        r.queries.length > 0 && ['queries', `Queries (${r.queries.length})`]
      ].filter(Boolean) as [Tab, string][])
    : []
  const active = tabs.some(([t]) => t === tab) ? tab : 'dump'
  const blocks = r ? tinkerBlocks(r, lineOffset) : []
  const showLines = blocks.length > 1 || (r?.dumps?.length ?? 0) > 0
  const copyText =
    !r ? outcome.error ?? ''
    : r.error ? `${r.error.class}: ${r.error.message}`
    : active === 'json' ? JSON.stringify(r.json, null, 2)
    : active === 'output' ? r.output
    : active === 'queries' ? r.queries.map((q) => q.sql).join(';\n')
    : blocks.map((b) => b.text).join('\n\n')

  return (
    <div className="result">
      <Head ok={ok} label={outcome.label} copy={copyText}>
        {r && (
          <>
            {r.type && <code title={r.type}>{r.type.split('\\').pop()}</code>}
            {r.exited && <span title="Gestopt met dd() of exit">dd()</span>}
            {r.rolledBack && <span className="badge warn">teruggedraaid</span>}
            <span>{ms(r.durationMs)}</span>
            {r.memoryPeakMb > 0 && <span>{r.memoryPeakMb} MB</span>}
          </>
        )}
      </Head>
      {outcome.error && <pre className="output error selectable">{outcome.error}</pre>}
      {r?.error && (
        <div className="error-box selectable">
          <div className="title">
            {r.error.class}: <span style={{ fontWeight: 400 }}>{r.error.message}</span>
          </div>
          {r.error.file && r.error.class !== 'VonkRunnerError' && (
            <div className="loc">
              {r.error.file.includes("eval()'d code") ? 'Jouw code' : r.error.file}, regel {r.error.line}
            </div>
          )}
          {r.error.trace && (
            <details className="disclosure">
              <summary className="small">Stack trace</summary>
              <pre style={{ marginTop: 6 }}>{r.error.trace}</pre>
            </details>
          )}
          {r.raw?.stdout && (
            <details className="disclosure">
              <summary className="small">Ruwe output</summary>
              <pre style={{ marginTop: 6 }}>{r.raw.stdout}</pre>
            </details>
          )}
        </div>
      )}
      {r && !r.error && tabs.length > 1 && (
        <div className="result-tabs">
          {tabs.map(([id, label]) => (
            <button key={id} className={active === id ? 'active' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {r && !r.error && active === 'dump' && (
        <div className="out-blocks">
          {blocks.map((b, i) => (
            <div key={i} className="out-block">
              {showLines && b.line && (
                <button
                  className="line-ref"
                  title={onLine ? 'Naar deze regel in de editor' : undefined}
                  disabled={!onLine}
                  onClick={() => b.line && onLine?.(b.line)}
                >
                  regel {b.line}
                </button>
              )}
              <pre className="output selectable">{b.text}</pre>
            </div>
          ))}
        </div>
      )}
      {r && !r.error && active === 'json' && <pre className="output selectable">{JSON.stringify(r.json, null, 2)}</pre>}
      {r && (active === 'output' || (r.error && r.output)) && <pre className="output selectable">{r.output}</pre>}
      {r && !r.error && active === 'queries' && (
        <div>
          {r.queries.map((q, i) => (
            <div key={i} className="query-row selectable">
              <code>{q.sql}</code>
              <span className="subtle tiny">{ms(q.timeMs)}</span>
              {q.bindings.length > 0 && <span className="bindings mono">{JSON.stringify(q.bindings)}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
