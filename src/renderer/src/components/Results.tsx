import { ArrowDown, ArrowUp, CheckCircle2, XCircle } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { ExecResult, RunOutcome, TinkerResult } from '@shared/types'
import { t, tn } from '@shared/i18n'
import { compare, compareCells, formatCell, toTable, type TableData } from '../data'
import { usePersistent } from '../state'
import { CopyButton, Switch } from '../ui'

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
      {r && !r.stdout && !r.stderr && <div className="output empty">{t('No output')}</div>}
    </div>
  )
}

type Tab = 'dump' | 'table' | 'json' | 'output' | 'queries'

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
  // Laatst gekozen tab onthouden: wie de tabel prettig vindt, krijgt die de volgende keer weer.
  const [tab, setTab] = usePersistent<Tab>('result:tab', 'dump')
  const ok = !!(outcome.ok && r?.ok)
  const hasJson = r && r.json !== null && r.json !== undefined && typeof r.json === 'object'
  const table = useMemo(() => (r && !r.error && hasJson && !r.returnIsDump ? toTable(r.json) : null), [r, hasJson])

  const tabs: [Tab, string][] = r
    ? ([
        ['dump', t('Result')],
        table && ['table', table.shape === 'record' ? t('Fields') : t('Table ({n})', { n: table.total })],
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
    : active === 'table' && table ? tableToTsv(table)
    : active === 'output' ? r.output
    : active === 'queries' ? r.queries.map((q) => q.sql).join(';\n')
    : blocks.map((b) => b.text).join('\n\n')

  return (
    <div className="result">
      <Head ok={ok} label={outcome.label} copy={copyText}>
        {r && (
          <>
            {r.type && <code title={r.type}>{r.type.split('\\').pop()}</code>}
            {r.exited && <span title={t('Stopped with dd() or exit')}>dd()</span>}
            {r.rolledBack && <span className="badge warn">{t('rolled back')}</span>}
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
              {t('{file}, line {line}', { file: r.error.file.includes("eval()'d code") ? t('Your code') : r.error.file, line: r.error.line })}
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
              <summary className="small">{t('Raw output')}</summary>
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
                  title={onLine ? t('Go to this line in the editor') : undefined}
                  disabled={!onLine}
                  onClick={() => b.line && onLine?.(b.line)}
                >
                  {t('line {line}', { line: b.line })}
                </button>
              )}
              <pre className="output selectable">{b.text}</pre>
            </div>
          ))}
        </div>
      )}
      {r && !r.error && active === 'table' && table && <DataTable table={table} />}
      {r && !r.error && active === 'json' && <pre className="output selectable">{JSON.stringify(r.json, null, 2)}</pre>}
      {r && (active === 'output' || (r.error && r.output)) && <pre className="output selectable">{r.output}</pre>}
      {r && !r.error && active === 'queries' && (
        <div className="query-list">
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

function tableToTsv(t: TableData): string {
  return [t.columns.join('\t'), ...t.rows.map((row) => row.map((c) => formatCell(c).replace(/[\t\n]/g, ' ')).join('\t'))].join('\n')
}

export function DataTable({ table }: { table: TableData }) {
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null)
  const rows = useMemo(() => {
    if (!sort) return table.rows
    return [...table.rows].sort((a, b) => compareCells(a[sort.col], b[sort.col]) * sort.dir)
  }, [table, sort])
  const toggle = (col: number) =>
    setSort((s) => (s?.col === col ? (s.dir === 1 ? { col, dir: -1 } : null) : { col, dir: 1 }))
  return (
    <div className="data-table-wrap">
      <table className="data-table selectable">
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={c} onClick={() => table.shape === 'list' && toggle(i)} className={table.shape === 'list' ? 'sortable' : ''}>
                {c}
                {sort?.col === i && (sort.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j} className={v === null || v === undefined ? 'null' : typeof v === 'number' ? 'num' : ''} title={typeof v === 'object' && v !== null ? JSON.stringify(v, null, 2) : undefined}>
                  {formatCell(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.total > table.rows.length && (
        <div className="subtle small data-table-more">
          {t('First {n} of {total} rows', { n: table.rows.length, total: table.total })}
        </div>
      )}
    </div>
  )
}

/** Zet de uitkomsten van meerdere sites naast elkaar en markeert verschillen. */
export function ComparePanel({ outcomes }: { outcomes: RunOutcome<TinkerResult>[] }) {
  const [onlyDiff, setOnlyDiff] = useState(true)
  const values = outcomes.map((o) => {
    const r = o.result
    if (!o.ok || !r) return { [t('error')]: o.error }
    if (r.error) return { [t('error')]: `${r.error.class}: ${r.error.message}` }
    if (r.json !== null && r.json !== undefined) return r.json
    return r.dump
  })
  const cmp = useMemo(() => compare(values), [outcomes]) // eslint-disable-line react-hooks/exhaustive-deps
  // Zonder verschillen gewoon alles tonen: dan is er niets om op te filteren.
  const keys = onlyDiff && cmp.differing.size ? cmp.keys.filter((k) => cmp.differing.has(k)) : cmp.keys
  const shown = keys.slice(0, 500)
  return (
    <div className="compare">
      <div className="compare-head">
        {cmp.differing.size === 0 ? (
          <span>
            <CheckCircle2 className="icon-12 ok-text" /> {t('All {n} sites return the same result', { n: outcomes.length })}
          </span>
        ) : (
          <span>
            <strong>{cmp.differing.size}</strong> {tn(cmp.keys.length, 'of {n} value differs', 'of {n} values differ')}
          </span>
        )}
        <span className="spacer" />
        <Switch checked={onlyDiff && cmp.differing.size > 0} onChange={setOnlyDiff} disabled={!cmp.differing.size} label={t('Only differences')} />
      </div>
      {shown.length > 0 && (
        <div className="data-table-wrap">
          <table className="data-table compare-table selectable">
            <thead>
              <tr>
                <th>{t('Field')}</th>
                {outcomes.map((o, i) => (
                  <th key={i}>{o.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((k) => {
                const row = cmp.values.get(k)!
                const diff = cmp.differing.has(k)
                return (
                  <tr key={k} className={diff ? 'diff' : ''}>
                    <td className="key">{k}</td>
                    {row.map((v, i) => (
                      <td key={i} className={v === undefined ? 'null' : diff && v !== row[0] ? 'changed' : ''}>
                        {v === undefined ? '—' : v.length > 200 ? `${v.slice(0, 197)}…` : v}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
          {keys.length > shown.length && <div className="subtle small data-table-more">{t('First {n} of {total}', { n: shown.length, total: keys.length })}</div>}
        </div>
      )}
    </div>
  )
}
