import { ShieldAlert, ShieldQuestion } from 'lucide-react'
import { useEffect, useState } from 'react'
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
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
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
      title={production ? 'Agent wil iets uitvoeren op productie' : 'Agent vraagt om akkoord'}
      description={
        <>
          Beoordeel de code hieronder. Zonder reactie wordt het verzoek over {countdown} afgewezen.
          {queue.length > 1 && ` Nog ${queue.length - 1} verzoek(en) in de wachtrij.`}
        </>
      }
      onClose={() => respond(false)}
      footer={
        <>
          <span className="subtle small grow">
            <Kbd>Esc</Kbd> afwijzen
          </span>
          <button className="btn" onClick={() => respond(false)}>
            Afwijzen
          </button>
          <button className={`btn ${production ? 'danger' : 'primary'}`} onClick={() => respond(true)}>
            {production ? 'Toestaan op productie' : 'Toestaan'}
          </button>
        </>
      }
    >
      <dl className="dl">
        <dt>Agent</dt>
        <dd>
          <strong>{current.client}</strong>
        </dd>
        <dt>Actie</dt>
        <dd className="mono">{current.action}</dd>
        <dt>Doel</dt>
        <dd>{current.targetLabel}</dd>
        {current.environment && (
          <>
            <dt>Omgeving</dt>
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
