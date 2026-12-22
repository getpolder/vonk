import { ExternalLink, Monitor, Moon, Sun, Zap } from 'lucide-react'
import { useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { LANGUAGES, t, type Language } from '@shared/i18n'
import { useTheme } from '../theme'
import { Segmented, useFeedback } from '../ui'

export function SettingsView({ state }: { state: StateSnapshot }) {
  const { preference, setPreference } = useTheme()
  const feedback = useFeedback()
  const [timeout, setTimeoutValue] = useState(String(state.data.settings.execTimeoutSec))
  const valid = Number(timeout) >= 5 && Number(timeout) <= 3600
  const language: Language = state.data.settings.language ?? 'en'

  return (
    <div className="page">
      <div className="page-inner" style={{ maxWidth: 860 }}>
        <div className="page-header">
          <h1>{t('Settings')}</h1>
        </div>
        <div className="card" style={{ padding: '0 20px' }}>
          <div className="settings-section">
            <div>
              <h2>{t('Appearance')}</h2>
              <p className="subtle small">{t('Follow your system or always use light or dark.')}</p>
            </div>
            <div>
              <Segmented
                value={preference}
                onChange={setPreference}
                options={[
                  { value: 'system', label: t('System'), icon: <Monitor /> },
                  { value: 'light', label: t('Light'), icon: <Sun /> },
                  { value: 'dark', label: t('Dark'), icon: <Moon /> }
                ]}
              />
            </div>
          </div>
          <div className="settings-section">
            <div>
              <h2>{t('Language')}</h2>
              <p className="subtle small">{t('The language of the Vonk interface.')}</p>
            </div>
            <div>
              <Segmented
                value={language}
                onChange={(language) => void window.vonk.updateSettings({ language })}
                options={LANGUAGES.map((l) => ({ value: l.value, label: l.label }))}
              />
            </div>
          </div>
          <div className="settings-section">
            <div>
              <h2>{t('Execution')}</h2>
              <p className="subtle small">{t('How long a command or Tinker script may run at most.')}</p>
            </div>
            <div className="row">
              <input
                className="input mono"
                style={{ width: 90 }}
                value={timeout}
                onChange={(e) => setTimeoutValue(e.target.value)}
              />
              <span className="muted">{t('seconds')}</span>
              <button
                className="btn"
                disabled={!valid || Number(timeout) === state.data.settings.execTimeoutSec}
                onClick={async () => {
                  await window.vonk.updateSettings({ execTimeoutSec: Number(timeout) })
                  feedback.toast(t('Timeout saved'))
                }}
              >
                {t('Save')}
              </button>
              {!valid && <span className="danger-text small">{t('Between 5 and 3600')}</span>}
            </div>
          </div>
          <div className="settings-section">
            <div>
              <h2>{t('Security')}</h2>
              <p className="subtle small">{t('How Vonk handles your data.')}</p>
            </div>
            <ul className="muted small" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <li>
                {t('Passwords and passphrases:')}{' '}
                {state.secureStorage ? (
                  <span className="ok-text">{t('encrypted in your system keychain')}</span>
                ) : (
                  <span className="danger-text">{t('no keychain available; use an SSH agent or key')}</span>
                )}
              </li>
              <li>{t('Host keys are remembered on first connection; a changed key blocks the connection.')}</li>
              <li>{t('The MCP server is only reachable from this computer and requires a token.')}</li>
            </ul>
          </div>
          <div className="settings-section">
            <div>
              <h2>{t('About')}</h2>
            </div>
            <div className="about">
              <div className="about-app">
                <span className="brand-mark about-mark">
                  <Zap />
                </span>
                <div>
                  <div className="about-name">Vonk</div>
                  <div className="muted small">{t('Version {version}', { version: __APP_VERSION__ })}</div>
                </div>
              </div>
              <div className="about-links">
                <a href="https://github.com/getpolder/vonk" target="_blank" rel="noreferrer">
                  GitHub <ExternalLink />
                </a>
                <a href="https://github.com/getpolder/vonk/releases" target="_blank" rel="noreferrer">
                  {t('Releases')} <ExternalLink />
                </a>
              </div>
              <div className="about-maker">
                <p>
                  {t('Vonk is made by')}{' '}
                  <a href="https://polder.work" target="_blank" rel="noreferrer">
                    Polder
                  </a>
                  .{' '}
                  {t(
                    'Polder brings your team\'s backlog, docs and chat together in one workspace: issues and projects, decisions, a knowledge base, customers and incidents, all in one place.'
                  )}
                </p>
                <a className="about-cta" href="https://polder.work" target="_blank" rel="noreferrer">
                  polder.work <ExternalLink />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
