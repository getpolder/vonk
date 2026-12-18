import { useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import {
  LOCAL_SERVER_ID,
  MCP_ACCESS_LABELS,
  type ExecResult,
  type McpAccess,
  type Server,
  type Site,
  type SshConfigHost
} from '@shared/types'
import { EnvBadge, Field, Modal } from '../components/common'
import { groupedTargets } from '../state'

type ServerDraft = Omit<Server, 'id'> & { id?: string }
type SiteDraft = Omit<Site, 'id'> & { id?: string }

const NEW_SERVER: ServerDraft = {
  name: '',
  host: '',
  port: 22,
  username: 'forge',
  auth: { type: 'agent' },
  mcpAccess: 'read'
}

function AccessSelect(props: { value: McpAccess; onChange: (v: McpAccess) => void }) {
  return (
    <select value={props.value} onChange={(e) => props.onChange(e.target.value as McpAccess)}>
      {(Object.keys(MCP_ACCESS_LABELS) as McpAccess[]).map((k) => (
        <option key={k} value={k}>
          {MCP_ACCESS_LABELS[k]}
        </option>
      ))}
    </select>
  )
}

function ServerForm(props: { state: StateSnapshot; initial: ServerDraft; onClose: () => void }) {
  const [d, setD] = useState<ServerDraft>(props.initial)
  const [password, setPassword] = useState<string | undefined>(undefined)
  const [passphrase, setPassphrase] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const stored = d.id ? props.state.secrets[d.id] : undefined

  const save = async () => {
    setError(null)
    if (!d.name.trim() || !d.host.trim() || !d.username.trim()) return setError('Naam, host en gebruiker zijn verplicht.')
    try {
      await window.vonk.saveServer(d, { password, passphrase })
      props.onClose()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Modal title={d.id ? `Server bewerken` : 'Nieuwe server'} onClose={props.onClose}>
      <div className="grid2">
        <Field label="Naam">
          <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus />
        </Field>
        <Field label="Groep" hint="Bijv. klantnaam">
          <input value={d.group ?? ''} onChange={(e) => setD({ ...d, group: e.target.value || undefined })} />
        </Field>
        <Field label="Host">
          <input value={d.host} onChange={(e) => setD({ ...d, host: e.target.value })} placeholder="1.2.3.4 of host.nl" />
        </Field>
        <Field label="Poort">
          <input type="number" value={d.port} onChange={(e) => setD({ ...d, port: Number(e.target.value) || 22 })} />
        </Field>
        <Field label="Gebruiker">
          <input value={d.username} onChange={(e) => setD({ ...d, username: e.target.value })} />
        </Field>
        <Field label="Authenticatie">
          <select
            value={d.auth.type}
            onChange={(e) => {
              const type = e.target.value as Server['auth']['type']
              setD({ ...d, auth: type === 'key' ? { type, keyPath: '~/.ssh/id_ed25519' } : { type } })
            }}
          >
            <option value="agent">SSH-agent</option>
            <option value="key">Private key</option>
            <option value="password">Wachtwoord</option>
          </select>
        </Field>
        {d.auth.type === 'key' && (
          <>
            <Field label="Pad naar key">
              <input value={d.auth.keyPath} onChange={(e) => setD({ ...d, auth: { type: 'key', keyPath: e.target.value } })} />
            </Field>
            <Field label="Passphrase" hint={stored?.passphrase ? 'Opgeslagen – leeg laten om te behouden' : 'Optioneel'}>
              <input type="password" value={passphrase ?? ''} onChange={(e) => setPassphrase(e.target.value)} />
            </Field>
          </>
        )}
        {d.auth.type === 'password' && (
          <Field label="Wachtwoord" hint={stored?.password ? 'Opgeslagen – leeg laten om te behouden' : 'Versleuteld opgeslagen in je keychain'}>
            <input type="password" value={password ?? ''} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        <Field label="Jump host" hint="Verbinden via een bastion">
          <select value={d.jumpServerId ?? ''} onChange={(e) => setD({ ...d, jumpServerId: e.target.value || undefined })}>
            <option value="">Geen</option>
            {props.state.data.servers
              .filter((s) => s.id !== d.id)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="MCP-toegang (shell op server)">
          <AccessSelect value={d.mcpAccess} onChange={(mcpAccess) => setD({ ...d, mcpAccess })} />
        </Field>
      </div>
      <Field label="Notities">
        <textarea rows={2} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value || undefined })} />
      </Field>
      {d.hostKeyFingerprint && (
        <div className="muted small">
          Host key: <code>SHA256:{d.hostKeyFingerprint}</code>
        </div>
      )}
      {error && <div className="error-text">{error}</div>}
      <div className="row end">
        <button onClick={props.onClose}>Annuleren</button>
        <button className="primary" onClick={save}>
          Opslaan
        </button>
      </div>
    </Modal>
  )
}

function SiteForm(props: { state: StateSnapshot; initial: SiteDraft; onClose: () => void }) {
  const [d, setD] = useState<SiteDraft>(props.initial)
  const [check, setCheck] = useState<ExecResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const detect = async () => {
    setChecking(true)
    setCheck(null)
    try {
      setCheck(await window.vonk.detectSite(d.serverId, d.path, d.phpBinary))
    } catch (e) {
      setCheck({ stdout: '', stderr: (e as Error).message, exitCode: 1, durationMs: 0 })
    } finally {
      setChecking(false)
    }
  }

  const save = async () => {
    if (!d.name.trim() || !d.path.trim()) return setError('Naam en pad zijn verplicht.')
    await window.vonk.saveSite(d)
    props.onClose()
  }

  return (
    <Modal title={d.id ? 'Site bewerken' : 'Nieuwe Laravel-site'} onClose={props.onClose}>
      <div className="grid2">
        <Field label="Naam">
          <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus />
        </Field>
        <Field label="Server">
          <select value={d.serverId} onChange={(e) => setD({ ...d, serverId: e.target.value })}>
            <option value={LOCAL_SERVER_ID}>Lokaal (deze computer)</option>
            {props.state.data.servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Projectpad" hint="De map met artisan, bv. /home/forge/example.com/current">
          <input value={d.path} onChange={(e) => setD({ ...d, path: e.target.value })} />
        </Field>
        <Field label="PHP-binary" hint="Bijv. php, php8.3 of /usr/bin/php8.3">
          <input value={d.phpBinary} onChange={(e) => setD({ ...d, phpBinary: e.target.value })} />
        </Field>
        <Field label="Omgeving">
          <select value={d.environment} onChange={(e) => setD({ ...d, environment: e.target.value as Site['environment'] })}>
            <option value="production">Productie</option>
            <option value="staging">Staging</option>
            <option value="development">Development</option>
            <option value="local">Lokaal</option>
          </select>
        </Field>
        <Field label="MCP-toegang">
          <AccessSelect value={d.mcpAccess} onChange={(mcpAccess) => setD({ ...d, mcpAccess })} />
        </Field>
      </div>
      <Field label="Notities voor agents" hint="Bijv. 'queue draait via Horizon', 'gebruik tenant X'">
        <textarea rows={2} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value || undefined })} />
      </Field>
      {check && (
        <pre className={`out ${check.exitCode === 0 ? '' : 'error'}`}>{(check.stdout + check.stderr).trim() || '(geen output)'}</pre>
      )}
      {error && <div className="error-text">{error}</div>}
      <div className="row end">
        <button onClick={detect} disabled={checking || !d.path}>
          {checking ? 'Controleren…' : 'Controleer project'}
        </button>
        <span className="spacer" />
        <button onClick={props.onClose}>Annuleren</button>
        <button className="primary" onClick={save}>
          Opslaan
        </button>
      </div>
    </Modal>
  )
}

function ImportSshConfig(props: { state: StateSnapshot; onClose: () => void }) {
  const [hosts, setHosts] = useState<SshConfigHost[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  if (hosts === null) {
    void window.vonk.importSshConfig().then((h) => {
      const known = new Set(props.state.data.servers.map((s) => `${s.username}@${s.host}:${s.port}`))
      setHosts(h.filter((x) => !known.has(`${x.username}@${x.host}:${x.port}`)))
    })
  }
  const doImport = async () => {
    for (const h of hosts ?? []) {
      if (!selected.has(h.alias)) continue
      await window.vonk.saveServer(
        {
          name: h.alias,
          host: h.host,
          port: h.port,
          username: h.username ?? 'root',
          auth: h.identityFile ? { type: 'key', keyPath: h.identityFile } : { type: 'agent' },
          mcpAccess: 'read'
        },
        {}
      )
    }
    props.onClose()
  }
  return (
    <Modal title="Importeren uit ~/.ssh/config" onClose={props.onClose}>
      {hosts === null && <div className="muted">Laden…</div>}
      {hosts?.length === 0 && <div className="muted">Geen nieuwe hosts gevonden.</div>}
      <div className="import-list">
        {hosts?.map((h) => (
          <label key={h.alias} className="check">
            <input
              type="checkbox"
              checked={selected.has(h.alias)}
              onChange={() => {
                const next = new Set(selected)
                if (next.has(h.alias)) next.delete(h.alias)
                else next.add(h.alias)
                setSelected(next)
              }}
            />
            <strong>{h.alias}</strong>
            <span className="muted small">
              {h.username ?? '?'}@{h.host}:{h.port} {h.identityFile ? `· ${h.identityFile}` : ''}
            </span>
          </label>
        ))}
      </div>
      <div className="row end">
        <button onClick={props.onClose}>Annuleren</button>
        <button className="primary" disabled={!selected.size} onClick={doImport}>
          Importeer {selected.size || ''}
        </button>
      </div>
    </Modal>
  )
}

export function ServersView({ state, onOpenTerminal }: { state: StateSnapshot; onOpenTerminal: (serverId: string) => void }) {
  const [serverForm, setServerForm] = useState<ServerDraft | null>(null)
  const [siteForm, setSiteForm] = useState<SiteDraft | null>(null)
  const [importing, setImporting] = useState(false)
  const [tests, setTests] = useState<Record<string, { busy: boolean; text?: string; ok?: boolean }>>({})

  const test = async (id: string) => {
    setTests((t) => ({ ...t, [id]: { busy: true } }))
    try {
      const r = await window.vonk.testServer(id)
      setTests((t) => ({ ...t, [id]: { busy: false, ok: r.exitCode === 0, text: (r.stdout + r.stderr).trim() } }))
    } catch (e) {
      setTests((t) => ({ ...t, [id]: { busy: false, ok: false, text: (e as Error).message } }))
    }
  }

  const copySsh = async (id: string) => navigator.clipboard.writeText(await window.vonk.sshCommand(id))

  const newSite = (serverId: string): SiteDraft => ({
    serverId,
    name: '',
    path: serverId === LOCAL_SERVER_ID ? '' : '/home/forge/',
    phpBinary: 'php',
    environment: serverId === LOCAL_SERVER_ID ? 'local' : 'production',
    mcpAccess: 'read'
  })

  const groups = groupedTargets(state)

  return (
    <div className="page">
      <div className="toolbar">
        <h1 className="grow">Servers &amp; sites</h1>
        <button onClick={() => setImporting(true)}>Importeer ~/.ssh/config</button>
        <button onClick={() => setSiteForm(newSite(LOCAL_SERVER_ID))}>+ Lokale site</button>
        <button className="primary" onClick={() => setServerForm({ ...NEW_SERVER })}>
          + Server
        </button>
      </div>
      {!groups.length && (
        <div className="empty">
          <p>Voeg je eerste server toe, of importeer ze uit je SSH-config.</p>
        </div>
      )}
      <div className="server-cards">
        {groups.map(({ server: g, sites }) => {
          const server = state.data.servers.find((s) => s.id === g.id)
          const t = tests[g.id]
          return (
            <div key={g.id} className="card">
              <div className="card-head">
                <div className="grow">
                  <h3>
                    {g.name} {server?.group && <span className="muted small">· {server.group}</span>}
                  </h3>
                  {server && (
                    <div className="muted small mono">
                      {server.username}@{server.host}
                      {server.port !== 22 ? `:${server.port}` : ''} · MCP: {server.mcpAccess}
                    </div>
                  )}
                </div>
                {server && (
                  <div className="row">
                    <button title="Ingebouwde terminal" onClick={() => onOpenTerminal(server.id)}>
                      Terminal
                    </button>
                    <button title="Openen in je eigen terminal-app" onClick={() => window.vonk.openExternalSsh(server.id)}>
                      Extern
                    </button>
                    <button title="Kopieer ssh-commando" onClick={() => copySsh(server.id)}>
                      ⧉
                    </button>
                    <button onClick={() => test(server.id)} disabled={t?.busy}>
                      {t?.busy ? 'Testen…' : 'Test'}
                    </button>
                    <button onClick={() => setServerForm(server)}>Bewerken</button>
                  </div>
                )}
              </div>
              {t?.text && <pre className={`out ${t.ok ? '' : 'error'}`}>{t.text}</pre>}
              {t?.text?.includes('Host key') && server && (
                <button className="danger small" onClick={() => window.vonk.resetHostKey(server.id).then(() => test(server.id))}>
                  Nieuwe host key vertrouwen
                </button>
              )}
              <div className="site-list">
                {sites.map((site) => (
                  <div key={site.id} className="site-row">
                    <span className="grow">
                      <strong>{site.name}</strong> <EnvBadge env={site.environment} />
                      <div className="muted small mono">{site.path}</div>
                    </span>
                    <span className="muted small">MCP: {site.mcpAccess}</span>
                    <button onClick={() => setSiteForm(site)}>Bewerken</button>
                    <button
                      className="ghost"
                      onClick={() => confirm(`Site "${site.name}" verwijderen?`) && window.vonk.deleteSite(site.id)}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button className="ghost small" onClick={() => setSiteForm(newSite(g.id))}>
                  + Laravel-site toevoegen
                </button>
              </div>
              {server && (
                <div className="row end">
                  <button
                    className="ghost danger-text small"
                    onClick={() =>
                      confirm(`Server "${server.name}" en de bijbehorende sites verwijderen?`) &&
                      window.vonk.deleteServer(server.id)
                    }
                  >
                    Server verwijderen
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {serverForm && <ServerForm state={state} initial={serverForm} onClose={() => setServerForm(null)} />}
      {siteForm && <SiteForm state={state} initial={siteForm} onClose={() => setSiteForm(null)} />}
      {importing && <ImportSshConfig state={state} onClose={() => setImporting(false)} />}
    </div>
  )
}
