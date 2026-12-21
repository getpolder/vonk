import { CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { t } from '@shared/i18n'
import { Kbd } from '../ui'

export interface Command {
  id: string
  group: string
  label: string
  hint?: string
  icon: ReactNode
  keywords?: string
  run: () => void
}

/** Snel zoeken en uitvoeren: verbinden met servers, sites openen, navigeren. */
export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const filtered = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) return commands
    return commands.filter((c) => {
      const hay = `${c.label} ${c.group} ${c.hint ?? ''} ${c.keywords ?? ''}`.toLowerCase()
      return terms.every((term) => hay.includes(term))
    })
  }, [commands, query])

  useEffect(() => setIndex(0), [query])
  useEffect(() => {
    listRef.current?.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const run = (c: Command | undefined) => {
    if (!c) return
    onClose()
    c.run()
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIndex((i) => Math.min(filtered.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(filtered[index])
    } else if (e.key === 'Escape') {
      onClose()
    }
  }

  let lastGroup = ''
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog palette">
        <div className="palette-input">
          <Search />
          <input
            autoFocus
            placeholder={t('Connect to a server, open a site, find a script…')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKey}
          />
        </div>
        <div className="palette-list" ref={listRef}>
          {!filtered.length && <div className="subtle" style={{ padding: 14 }}>{t('No results for “{query}”.', { query })}</div>}
          {filtered.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null
            lastGroup = c.group
            return (
              <div key={c.id}>
                {header && <div className="palette-group">{header}</div>}
                <div
                  className={`palette-item ${i === index ? 'active' : ''}`}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(c)}
                >
                  {c.icon}
                  <span className="ellipsis">{c.label}</span>
                  {c.hint && <span className="hint ellipsis">{c.hint}</span>}
                </div>
              </div>
            )
          })}
        </div>
        <div className="palette-footer">
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t('navigate')}
          </span>
          <span>
            <Kbd>
              <CornerDownLeft size={10} />
            </Kbd>{' '}
            {t('open')}
          </span>
          <span>
            <Kbd>Esc</Kbd> {t('close')}
          </span>
        </div>
      </div>
    </div>,
    document.body
  )
}
