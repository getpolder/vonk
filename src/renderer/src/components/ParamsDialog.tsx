import { Braces, Play } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { ScriptParam } from '@shared/params'
import { Dialog, Field } from '../ui'

/** Vraagt de waarden voor {{parameters}} in een script; onthoudt de laatst gebruikte per script. */
export function ParamsDialog(props: {
  scriptName: string
  params: ScriptParam[]
  initial: Record<string, string>
  onRun: (values: Record<string, string>) => void
  onClose: () => void
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(props.params.map((p) => [p.name, props.initial[p.name] ?? p.default ?? '']))
  )
  const invalid = props.params.find((p) => {
    const v = values[p.name]?.trim() ?? ''
    if (!v) return p.default === undefined
    return p.type === 'int' && !/^-?\d+$/.test(v)
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!invalid) props.onRun(values)
  }
  return (
    <Dialog
      title="Parameters invullen"
      description={`“${props.scriptName || 'Naamloos script'}” heeft ${props.params.length} parameter${props.params.length > 1 ? 's' : ''}. Waarden worden veilig gequote ingevoegd.`}
      icon={<Braces />}
      size="narrow"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={props.onClose}>
            Annuleren
          </button>
          <button type="submit" form="params-form" className="btn primary" disabled={!!invalid}>
            <Play /> Uitvoeren
          </button>
        </>
      }
    >
      <form id="params-form" className="col" style={{ gap: 12 }} onSubmit={submit}>
        {props.params.map((p, i) => {
          const v = values[p.name] ?? ''
          const bad = p.type === 'int' && v.trim() !== '' && !/^-?\d+$/.test(v.trim())
          return (
            <Field
              key={p.name}
              label={p.name}
              hint={
                bad
                  ? 'Moet een geheel getal zijn'
                  : [p.type === 'int' ? 'geheel getal' : 'tekst', p.default !== undefined ? `standaard: ${p.default || '(leeg)'}` : 'verplicht'].join(' · ')
              }
            >
              <input
                className={`input mono ${bad ? 'invalid' : ''}`}
                autoFocus={i === 0}
                inputMode={p.type === 'int' ? 'numeric' : undefined}
                placeholder={p.default}
                value={v}
                onChange={(e) => setValues({ ...values, [p.name]: e.target.value })}
              />
            </Field>
          )
        })}
      </form>
    </Dialog>
  )
}
