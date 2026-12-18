import { Monitor, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { useTheme } from '../theme'
import { Segmented, useFeedback } from '../ui'

export function SettingsView({ state }: { state: StateSnapshot }) {
  const { preference, setPreference } = useTheme()
  const feedback = useFeedback()
  const [timeout, setTimeoutValue] = useState(String(state.data.settings.execTimeoutSec))
  const valid = Number(timeout) >= 5 && Number(timeout) <= 3600

  return (
    <div className="page">
      <div className="page-inner" style={{ maxWidth: 860 }}>
        <div className="page-header">
          <h1>Instellingen</h1>
        </div>
        <div className="card" style={{ padding: '0 20px' }}>
          <div className="settings-section">
            <div>
              <h2>Weergave</h2>
              <p className="subtle small">Volg je systeem of kies vast licht of donker.</p>
            </div>
            <div>
              <Segmented
                value={preference}
                onChange={setPreference}
                options={[
                  { value: 'system', label: 'Systeem', icon: <Monitor /> },
                  { value: 'light', label: 'Licht', icon: <Sun /> },
                  { value: 'dark', label: 'Donker', icon: <Moon /> }
                ]}
              />
            </div>
          </div>
          <div className="settings-section">
            <div>
              <h2>Uitvoeren</h2>
              <p className="subtle small">Hoe lang een commando of tinker-script maximaal mag draaien.</p>
            </div>
            <div className="row">
              <input
                className="input mono"
                style={{ width: 90 }}
                value={timeout}
                onChange={(e) => setTimeoutValue(e.target.value)}
              />
              <span className="muted">seconden</span>
              <button
                className="btn"
                disabled={!valid || Number(timeout) === state.data.settings.execTimeoutSec}
                onClick={async () => {
                  await window.vonk.updateSettings({ execTimeoutSec: Number(timeout) })
                  feedback.toast('Timeout opgeslagen')
                }}
              >
                Opslaan
              </button>
              {!valid && <span className="danger-text small">Tussen 5 en 3600</span>}
            </div>
          </div>
          <div className="settings-section">
            <div>
              <h2>Beveiliging</h2>
              <p className="subtle small">Hoe Vonk met je gegevens omgaat.</p>
            </div>
            <ul className="muted small" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <li>
                Wachtwoorden en passphrases:{' '}
                {state.secureStorage ? (
                  <span className="ok-text">versleuteld in de keychain van je systeem</span>
                ) : (
                  <span className="danger-text">geen keychain beschikbaar; gebruik een SSH-agent of key</span>
                )}
              </li>
              <li>Host keys worden bij de eerste verbinding onthouden; een gewijzigde key blokkeert de verbinding.</li>
              <li>De MCP-server is alleen bereikbaar vanaf deze computer en vereist een token.</li>
            </ul>
          </div>
          <div className="settings-section">
            <div>
              <h2>Over</h2>
            </div>
            <p className="muted small">Vonk 0.1.0</p>
          </div>
        </div>
      </div>
    </div>
  )
}
