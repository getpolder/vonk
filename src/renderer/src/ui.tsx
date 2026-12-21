import { Check, Copy, AlertTriangle, CheckCircle2, Info, XCircle, MoreHorizontal } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { t } from '@shared/i18n'
import type { Site } from '@shared/types'

export const isMac = navigator.platform.toLowerCase().includes('mac')
export const MOD = isMac ? '⌘' : 'Ctrl'

export function Kbd({ children }: { children: ReactNode }) {
  return <span className="kbd">{children}</span>
}

export function Field(props: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${props.className ?? ''}`}>
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  )
}

export function Switch(props: {
  checked: boolean
  onChange: (v: boolean) => void
  label?: ReactNode
  title?: string
  tone?: 'warn'
  disabled?: boolean
}) {
  return (
    <label className={`switch ${props.tone ?? ''} ${props.disabled ? 'disabled' : ''}`} title={props.title}>
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <span className="track" />
      {props.label}
    </label>
  )
}

export function Segmented<T extends string>(props: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode; icon?: ReactNode }[]
}) {
  return (
    <div className="segmented" role="tablist">
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={props.value === o.value}
          className={props.value === o.value ? 'active' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  )
}

const ENV_TONE: Record<Site['environment'], string> = {
  production: 'danger',
  staging: 'warn',
  development: 'info',
  local: 'ok'
}

/** Label van een omgeving in de huidige taal. */
export function envLabel(env: Site['environment']): string {
  switch (env) {
    case 'production':
      return t('Production')
    case 'staging':
      return t('Staging')
    case 'development':
      return t('Development')
    case 'local':
      return t('Local')
  }
}

export function EnvBadge({ env }: { env: Site['environment'] }) {
  return <span className={`badge ${ENV_TONE[env]}`}>{envLabel(env)}</span>
}

export function EnvDot({ env }: { env: Site['environment'] }) {
  return <span className={`dot ${ENV_TONE[env]}`} title={envLabel(env)} />
}

export function Empty(props: { icon: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{props.icon}</div>
      <h2>{props.title}</h2>
      {props.children && <p className="muted">{props.children}</p>}
      {props.actions && <div className="row" style={{ marginTop: 6 }}>{props.actions}</div>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Popover
// ---------------------------------------------------------------------------

export function Popover(props: {
  anchor: RefObject<HTMLElement | null>
  open: boolean
  onClose: () => void
  align?: 'start' | 'end'
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    if (!props.open || !props.anchor.current) return
    const place = () => {
      const a = props.anchor.current!.getBoundingClientRect()
      const el = ref.current
      const w = el?.offsetWidth ?? 200
      const h = el?.offsetHeight ?? 200
      let left = props.align === 'end' ? a.right - w : a.left
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
      let top = a.bottom + 4
      if (top + h > window.innerHeight - 8 && a.top - h - 4 > 8) top = a.top - h - 4
      setPos({ top, left })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [props.open, props.anchor, props.align])

  useEffect(() => {
    if (!props.open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || props.anchor.current?.contains(t)) return
      props.onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        props.onClose()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [props.open, props.onClose, props.anchor])

  if (!props.open) return null
  return createPortal(
    <div
      ref={ref}
      className={`popover ${props.className ?? ''}`}
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}
    >
      {props.children}
    </div>,
    document.body
  )
}

export interface MenuEntry {
  label: string
  icon?: ReactNode
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

/** Knop met een uitklapmenu voor minder vaak gebruikte acties. */
export function MenuButton(props: {
  items: (MenuEntry | 'separator' | null | false | undefined)[]
  label?: ReactNode
  title?: string
  size?: 'sm'
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`btn ${props.label ? '' : 'icon'} ${props.size ?? ''} ghost`}
        title={props.title ?? t('More actions')}
        onClick={() => setOpen(!open)}
      >
        {props.label ?? <MoreHorizontal />}
      </button>
      <Popover anchor={ref} open={open} onClose={close} align={props.align ?? 'end'}>
        <div className="menu" role="menu">
          {props.items.map((item, i) =>
            !item ? null : item === 'separator' ? (
              <div key={i} className="menu-sep" />
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                className={`menu-item ${item.danger ? 'danger' : ''}`}
                disabled={item.disabled}
                onClick={() => {
                  close()
                  item.onSelect()
                }}
              >
                {item.icon}
                {item.label}
              </button>
            )
          )}
        </div>
      </Popover>
    </>
  )
}

// ---------------------------------------------------------------------------
// Dialoog
// ---------------------------------------------------------------------------

const dialogStack: symbol[] = []

export function Dialog(props: {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  iconTone?: 'danger' | 'warn'
  onClose: () => void
  children?: ReactNode
  footer?: ReactNode
  size?: 'wide' | 'narrow'
  className?: string
}) {
  const id = useRef(Symbol('dialog'))
  const onClose = useRef(props.onClose)
  onClose.current = props.onClose
  useEffect(() => {
    const me = id.current
    dialogStack.push(me)
    const onKey = (e: KeyboardEvent) => {
      // Alleen de bovenste dialoog reageert op Escape.
      if (e.key === 'Escape' && dialogStack[dialogStack.length - 1] === me) onClose.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      dialogStack.splice(dialogStack.indexOf(me), 1)
    }
  }, [])
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`dialog ${props.size ?? ''} ${props.className ?? ''}`} role="dialog" aria-modal>
        <div className="dialog-header">
          {props.icon && <div className={`dialog-icon ${props.iconTone ?? ''}`}>{props.icon}</div>}
          <div className="grow">
            <h2>{props.title}</h2>
            {props.description && <p className="muted small">{props.description}</p>}
          </div>
        </div>
        {props.children && <div className="dialog-body">{props.children}</div>}
        {props.footer && <div className="dialog-footer">{props.footer}</div>}
      </div>
    </div>,
    document.body
  )
}

interface ConfirmOptions {
  title: string
  message?: ReactNode
  confirmLabel?: string
  danger?: boolean
}

interface FeedbackApi {
  confirm(opts: ConfirmOptions): Promise<boolean>
  toast(message: ReactNode, kind?: 'success' | 'error' | 'info'): void
  copy(text: string, what?: string): void
}

const FeedbackContext = createContext<FeedbackApi | null>(null)

export function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackContext)
  if (!ctx) throw new Error('FeedbackProvider is missing')
  return ctx
}

interface ToastItem {
  id: number
  message: ReactNode
  kind: 'success' | 'error' | 'info'
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const toast = useCallback((message: ReactNode, kind: ToastItem['kind'] = 'success') => {
    const id = nextId.current++
    setToasts((t) => [...t.slice(-3), { id, message, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000)
  }, [])

  const api: FeedbackApi = {
    confirm: (opts) => new Promise((resolve) => setConfirmState({ ...opts, resolve })),
    toast,
    copy: (text, what = t('Copied to clipboard')) => {
      void navigator.clipboard.writeText(text).then(() => toast(what, 'info'))
    }
  }

  const finish = (v: boolean) => {
    confirmState?.resolve(v)
    setConfirmState(null)
  }

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      {confirmState && (
        <Dialog
          size="narrow"
          title={confirmState.title}
          description={confirmState.message}
          icon={confirmState.danger ? <AlertTriangle /> : <Info />}
          iconTone={confirmState.danger ? 'danger' : undefined}
          onClose={() => finish(false)}
          footer={
            <>
              <button className="btn" onClick={() => finish(false)}>
                {t('Cancel')}
              </button>
              <button className={`btn ${confirmState.danger ? 'danger' : 'primary'}`} autoFocus onClick={() => finish(true)}>
                {confirmState.confirmLabel ?? t('Continue')}
              </button>
            </>
          }
        />
      )}
      {createPortal(
        <div className="toasts">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              {t.kind === 'success' ? <CheckCircle2 /> : t.kind === 'error' ? <XCircle /> : <Info />}
              <div>{t.message}</div>
            </div>
          ))}
        </div>,
        document.body
      )}
    </FeedbackContext.Provider>
  )
}

export function CopyButton({ text, label, size }: { text: string; label?: string; size?: 'sm' }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className={`btn ${size ?? 'sm'} ${label ? '' : 'icon'} ghost copy`}
      title={t('Copy')}
      onClick={() => {
        void navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1200)
      }}
    >
      {done ? <Check /> : <Copy />}
      {label}
    </button>
  )
}

export function CodeBlock({ code, display, copy = true }: { code: string; display?: string; copy?: boolean }) {
  return (
    <div className="code-block">
      <pre className="selectable">{display ?? code}</pre>
      {copy && <CopyButton text={code} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Split pane met versleepbare scheiding (grootte wordt onthouden)
// ---------------------------------------------------------------------------

export function Split(props: {
  storageKey: string
  vertical?: boolean
  initial?: number
  min?: number
  max?: number
  first: ReactNode
  second: ReactNode
}) {
  const key = `vonk:split:${props.storageKey}`
  const [ratio, setRatio] = useState<number>(() => Number(localStorage.getItem(key)) || props.initial || 0.5)
  const [dragging, setDragging] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const min = props.min ?? 0.2
  const max = props.max ?? 0.8

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      const r = box.current!.getBoundingClientRect()
      const v = props.vertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width
      setRatio(Math.min(max, Math.max(min, v)))
    }
    const onUp = () => setDragging(false)
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    document.body.style.cursor = props.vertical ? 'row-resize' : 'col-resize'
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
    }
  }, [dragging, props.vertical, min, max])

  useEffect(() => {
    if (!dragging) localStorage.setItem(key, String(ratio))
  }, [dragging, ratio, key])

  return (
    <div ref={box} className={`split ${props.vertical ? 'vertical' : ''}`}>
      <div className="pane" style={{ flexBasis: `${ratio * 100}%`, flexGrow: 0, flexShrink: 0 }}>
        {props.first}
      </div>
      <div
        className={`gutter ${dragging ? 'dragging' : ''}`}
        onMouseDown={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDoubleClick={() => setRatio(props.initial ?? 0.5)}
      />
      <div className="pane" style={{ flex: 1 }}>
        {props.second}
      </div>
    </div>
  )
}
