import { ShieldAlert, ShieldQuestion } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t, tn } from '@shared/i18n'
import type { ApprovalRequest } from '@shared/types'
import { CodeBlock, Dialog, Kbd } from '../ui'

const TIMEOUT_S = 180

/** Toont verzoeken van agents die akkoord nodig hebben, één voor één. */
export function ApprovalDialog() {
  const [queue, setQueue] = useState<(ApprovalRequest & { receivedAt: number })[]>([])
  const [now, setNow] = useState(Date.now())

  useEffect(() => window.vonk.on('approval', (req) => setQueue((q) => [...q, { ...req, receivedAt: Date.now() }])), [])
  useEffect(() => {
    if (!queue.length) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [queue.length])

  const current = queue[0]
  // Main wijst na de timeout zelf af; haal verlopen verzoeken hier ook weg.
  useEffect(() => {
    if (current && now - current.receivedAt > TIMEOUT_S * 1000) setQueue((q) => q.slice(1))
  }, [now, current])

  if (!current) return null
  const respond = (ok: boolean) => {
    window.vonk.respondApproval(current.id, ok)
    setQueue((q) => q.slice(1))
  }
  const production = !!current.environment?.includes('production')
  const elapsed = Math.max(0, Math.floor((now - current.receivedAt) / 1000))
  const left = Math.max(0, TIMEOUT_S - elapsed)
  const countdown = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`

  return (
    <Dialog
      size="wide"
      className={`approval ${production ? 'production' : ''}`}
      icon={production ? <ShieldAlert /> : <ShieldQuestion />}
      iconTone={production ? 'danger' : 'warn'}
      title={production ? t('Agent wants to run something on production') : t('Agent requests approval')}
      description={
        <>
          {t('Review the code below. Without a response, the request will be denied in {countdown}.', { countdown })}
          {queue.length > 1 && ` ${tn(queue.length - 1, '{n} more request in the queue.', '{n} more requests in the queue.')}`}
        </>
      }
      onClose={() => respond(false)}
      footer={
        <>
          <span className="subtle small grow">
            <Kbd>Esc</Kbd> {t('deny')}
          </span>
          <button className="btn" onClick={() => respond(false)}>
            {t('Deny')}
          </button>
          <button className={`btn ${production ? 'danger' : 'primary'}`} onClick={() => respond(true)}>
            {production ? t('Allow on production') : t('Allow')}
          </button>
        </>
      }
    >
      <dl className="dl">
        <dt>{t('Agent')}</dt>
        <dd>
          <strong>{current.client}</strong>
        </dd>
        <dt>{t('Action')}</dt>
        <dd className="mono">{current.action}</dd>
        <dt>{t('Target')}</dt>
        <dd>{current.targetLabel}</dd>
        {current.environment && (
          <>
            <dt>{t('Environment')}</dt>
            <dd>
              <span className={`badge ${production ? 'danger' : 'warn'}`}>{current.environment}</span>
            </dd>
          </>
        )}
      </dl>
      <CodeBlock code={current.body} />
    </Dialog>
  )
}
