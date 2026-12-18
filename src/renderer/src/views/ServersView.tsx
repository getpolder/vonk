import {
  ChevronRight,
  Copy,
  ExternalLink,
  FileDown,
  Globe,
  KeyRound,
  Lock,
  Pencil,
  SquareChevronRight,
  Plus,
  Search,
  Server as ServerIcon,
  SquareTerminal,
  Trash2,
  Zap
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import {
  LOCAL_SERVER_ID,
  MCP_ACCESS_LABELS,
  rollbackPolicy,
  type ExecResult,
  type McpAccess,
  type RollbackPolicy,
  type Server,
  type Site,
  type SshConfigHost
} from '@shared/types'
import {
  Dialog,
  Empty,
  EnvBadge,
  Field,
  MenuButton,
  Segmented,
  useFeedback
} from '../ui'

type ServerDraft = Omit<Server, 'id'> & { id?: string }
type SiteDraft = Omit<Site, 'id'> & { id?: string }

const ROLLBACK_HINT: Record<RollbackPolicy, string> = {
  off: 'Rollback staat uit tenzij je hem aanzet.',
  default: 'Rollback staat aan; zonder rollback uitvoeren vraagt om bevestiging.',
  enforce:
    'Tinker draait altijd met rollback, ook voor agents. Geldt voor de database (standaardverbinding); mails, queues, cache en bestanden worden niet teruggedraaid.'
}

const ACCESS_SHORT: Record<McpAccess, string> = { off: 'Uit', read: 'Lezen', confirm: 'Bevestigen', full: 'Volledig' }

export function AccessSelect(props: { value: McpAccess; onChange: (v: McpAccess) => void; compact?: boolean }) {
  return (
    <select className={`input ${props.compact ? 'sm' : ''}`} value={props.value} onChange={(e) => props.onChange(e.target.value as McpAccess)}>
      {(Object.keys(MCP_ACCESS_LABELS) as McpAccess[]).map((k) => (
        <option key={k} value={k}>
          {props.compact ? ACCESS_SHORT[k] : MCP_ACCESS_LABELS[k]}
        </option>
      ))}
    </select>
  )
}

const AUTH_LABEL: Record<Server['auth']['type'], string> = { agent: 'SSH-agent', key: 'Private key', password: 'Wachtwoord' }

// ---------------------------------------------------------------------------
// Formulieren
// ---------------------------------------------------------------------------

function ServerForm(props: { state: StateSnapshot; initial: ServerDraft; onClose: (saved?: Server) => void }) {
  const feedback = useFeedback()
  const [d, setD] = useState<ServerDraft>(props.initial)
  const [password, setPassword] = useState<string | undefined>(undefined)
  const [passphrase, setPassphrase] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const stored = d.id ? props.state.secrets[d.id] : undefined

  const save = async () => {
    setError(null)
    if (!d.name.trim() || !d.host.trim() || !d.username.trim()) return setError('Naam, host en gebruiker zijn verplicht.')
    setBusy(true)
    try {
      const saved = await window.vonk.saveServer(d, { password, passphrase })
      feedback.toast(d.id ? 'Server bijgewerkt' : 'Server toegevoegd')
      props.onClose(saved)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={d.id ? 'Server bewerken' : 'Server toevoegen'}
      description="Verbindingsgegevens voor SSH. Wachtwoorden en passphrases worden versleuteld in je systeem-keychain bewaard."
      icon={<ServerIcon />}
      onClose={() => props.onClose()}
      footer={
        <>
          {error && <span className="danger-text small grow">{error}</span>}
          <button className="btn" onClick={() => props.onClose()}>
            Annuleren
          </button>
          <button className="btn primary" disabled={busy} onClick={save}>
            {d.id ? 'Opslaan' : 'Toevoegen'}
          </button>
        </>
      }
    >
      <form className="form-grid" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label="Naam" className="span-2">
          <input className="input" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="web-01" autoFocus />
        </Field>
        <Field label="Host">
          <input className="input mono" value={d.host} onChange={(e) => setD({ ...d, host: e.target.value })} placeholder="1.2.3.4 of host.example.com" />
        </Field>
        <div className="field-row">
          <Field label="Gebruiker" className="grow">
            <input className="input mono" value={d.username} onChange={(e) => setD({ ...d, username: e.target.value })} />
          </Field>
          <Field label="Poort">
            <input className="input mono" style={{ width: 72 }} type="number" value={d.port} onChange={(e) => setD({ ...d, port: Number(e.target.value) || 22 })} />
          </Field>
        </div>
        <Field label="Authenticatie" className="span-2">
          <Segmented
            value={d.auth.type}
            onChange={(type) => setD({ ...d, auth: type === 'key' ? { type, keyPath: '~/.ssh/id_ed25519' } : { type } })}
            options={[
              { value: 'agent', label: 'SSH-agent' },
              { value: 'key', label: 'Private key' },
              { value: 'password', label: 'Wachtwoord' }
            ]}
          />
        </Field>
        {d.auth.type === 'agent' && (
          <div className="span-2 subtle small">Gebruikt de keys die in je SSH-agent geladen zijn (aanbevolen).</div>
        )}
        {d.auth.type === 'key' && (
          <>
            <Field label="Pad naar private key">
              <input className="input mono" value={d.auth.keyPath} onChange={(e) => setD({ ...d, auth: { type: 'key', keyPath: e.target.value } })} />
            </Field>
            <Field label="Passphrase" hint={stored?.passphrase ? 'Opgeslagen; leeg laten om te behouden' : 'Optioneel'}>
              <input className="input" type="password" value={passphrase ?? ''} onChange={(e) => setPassphrase(e.target.value)} />
            </Field>
          </>
        )}
        {d.auth.type === 'password' && (
          <Field label="Wachtwoord" className="span-2" hint={stored?.password ? 'Opgeslagen; leeg laten om te behouden' : undefined}>
            <input className="input" type="password" value={password ?? ''} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        <details className="disclosure span-2" open={!!(d.group || d.jumpServerId || d.notes)}>
          <summary>
            <ChevronRight /> Geavanceerd
          </summary>
          <div className="disclosure-body form-grid">
            <Field label="Groep" hint="Bijv. klant of omgeving">
              <input className="input" value={d.group ?? ''} onChange={(e) => setD({ ...d, group: e.target.value || undefined })} />
            </Field>
            <Field label="Jump host" hint="Verbinden via een bastion-server">
              <select className="input" value={d.jumpServerId ?? ''} onChange={(e) => setD({ ...d, jumpServerId: e.target.value || undefined })}>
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
            <Field label="Agents: shell op deze server" className="span-2">
              <AccessSelect value={d.mcpAccess} onChange={(mcpAccess) => setD({ ...d, mcpAccess })} />
            </Field>
            <Field label="Notities" className="span-2">
              <textarea className="input" rows={2} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value || undefined })} />
            </Field>
          </div>
        </details>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

function SiteForm(props: { state: StateSnapshot; initial: SiteDraft; onClose: () => void }) {
  const feedback = useFeedback()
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
    if (!d.name.trim() || !d.path.trim()) return setError('Naam en projectpad zijn verplicht.')
    await window.vonk.saveSite(d)
    feedback.toast(d.id ? 'Site bijgewerkt' : 'Site toegevoegd')
    props.onClose()
  }

  return (
    <Dialog
      title={d.id ? 'Site bewerken' : 'Laravel-site toevoegen'}
      description="Een Laravel-project op deze server. Tinker en artisan draaien in deze map."
      icon={<Globe />}
      onClose={props.onClose}
      footer={
        <>
          {error && <span className="danger-text small grow">{error}</span>}
          <button className="btn" onClick={props.onClose}>
            Annuleren
          </button>
          <button className="btn primary" onClick={save}>
            {d.id ? 'Opslaan' : 'Toevoegen'}
          </button>
        </>
      }
    >
      <form className="form-grid" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label="Naam">
          <input className="input" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="shop.nl" autoFocus />
        </Field>
        <Field label="Server">
          <select className="input" value={d.serverId} onChange={(e) => setD({ ...d, serverId: e.target.value })}>
            <option value={LOCAL_SERVER_ID}>Lokaal (deze computer)</option>
            {props.state.data.servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Projectpad" className="span-2" hint="De map met artisan, bijv. /home/forge/shop.nl/current">
          <div className="field-row">
            <input className="input mono grow" value={d.path} onChange={(e) => setD({ ...d, path: e.target.value })} />
            <button type="button" className="btn" onClick={detect} disabled={checking || !d.path}>
              {checking ? <span className="spinner" /> : null}
              Controleren
            </button>
          </div>
        </Field>
        {check && (() => {
          const output = (check.stdout + check.stderr).trim()
          const permission = /permission denied/i.test(output)
          const warned = check.exitCode === 0 && (permission || /\b(warning|deprecated|notice)\b/i.test(output))
          const server = props.state.data.servers.find((s) => s.id === d.serverId)
          return (
            <div className={`callout span-2 check-output ${check.exitCode !== 0 ? 'danger' : warned ? 'warn' : 'ok'}`}>
              <div>
                <span className="mono selectable">{output || 'Geen output'}</span>
                {permission && (
                  <p className="check-hint">
                    De SSH-user{server ? ` (${server.username})` : ''} mag niet schrijven in de storage-map van deze
                    site. Log in als de user van de site, anders kan tinker cachebestanden aanmaken die de site zelf
                    niet meer kan overschrijven.
                  </p>
                )}
              </div>
            </div>
          )
        })()}
        <Field label="Omgeving" className="span-2">
          <Segmented
            value={d.environment}
            onChange={(environment) => setD({ ...d, environment })}
            options={[
              { value: 'production', label: 'Productie' },
              { value: 'staging', label: 'Staging' },
              { value: 'development', label: 'Development' },
              { value: 'local', label: 'Lokaal' }
            ]}
          />
        </Field>
        <Field
          label="Rollback bij tinker"
          className="span-2"
          hint={ROLLBACK_HINT[rollbackPolicy(d)]}
        >
          <Segmented
            value={rollbackPolicy(d)}
            onChange={(rollback) => setD({ ...d, rollback })}
            options={[
              { value: 'off', label: 'Standaard uit' },
              { value: 'default', label: 'Standaard aan' },
              { value: 'enforce', label: 'Altijd' }
            ]}
          />
        </Field>
        <Field label="Toegang voor agents (MCP)" className="span-2">
          <AccessSelect value={d.mcpAccess} onChange={(mcpAccess) => setD({ ...d, mcpAccess })} />
        </Field>
        <details className="disclosure span-2" open={d.phpBinary !== 'php' || !!d.notes}>
          <summary>
            <ChevronRight /> Geavanceerd
          </summary>
          <div className="disclosure-body form-grid">
            <Field label="PHP-binary" hint="Bijv. php8.3 of /usr/bin/php8.3">
              <input className="input mono" value={d.phpBinary} onChange={(e) => setD({ ...d, phpBinary: e.target.value })} />
            </Field>
            <div />
            <Field label="Notities voor agents" className="span-2" hint="Bijv. ‘queues draaien via Horizon’">
              <textarea className="input" rows={2} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value || undefined })} />
            </Field>
          </div>
        </details>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

function ImportSshConfig(props: { state: StateSnapshot; onClose: () => void }) {
  const feedback = useFeedback()
  const [hosts, setHosts] = useState<SshConfigHost[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  useEffect(() => {
    void window.vonk.importSshConfig().then((h) => {
      const known = new Set(props.state.data.servers.map((s) => `${s.username}@${s.host}:${s.port}`))
      setHosts(h.filter((x) => !known.has(`${x.username}@${x.host}:${x.port}`)))
    })
  }, [props.state.data.servers])

  const doImport = async () => {
    let n = 0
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
      n++
    }
    feedback.toast(`${n} server${n === 1 ? '' : 's'} geïmporteerd`)
    props.onClose()
  }

  const toggle = (alias: string) => {
    const next = new Set(selected)
    if (next.has(alias)) next.delete(alias)
    else next.add(alias)
    setSelected(next)
  }

  return (
    <Dialog
      title="Importeren uit ~/.ssh/config"
      description="Hosts die al in Vonk staan worden niet getoond."
      icon={<FileDown />}
      onClose={props.onClose}
      footer={
        <>
          {hosts && hosts.length > 0 && (
            <button className="btn ghost" onClick={() => setSelected(new Set(selected.size === hosts.length ? [] : hosts.map((h) => h.alias)))}>
              {selected.size === hosts.length ? 'Niets selecteren' : 'Alles selecteren'}
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>
            Annuleren
          </button>
          <button className="btn primary" disabled={!selected.size} onClick={doImport}>
            Importeren{selected.size ? ` (${selected.size})` : ''}
          </button>
        </>
      }
    >
      {hosts === null && <div className="row subtle"><span className="spinner" /> Laden…</div>}
      {hosts?.length === 0 && <div className="subtle">Geen nieuwe hosts gevonden.</div>}
      {hosts && hosts.length > 0 && (
        <div className="card" style={{ maxHeight: 360, overflow: 'auto' }}>
          <table className="table">
            <tbody>
              {hosts.map((h) => (
                <tr key={h.alias} className="clickable" onClick={() => toggle(h.alias)}>
                  <td style={{ width: 1 }}>
                    <input type="checkbox" className="checkbox" checked={selected.has(h.alias)} readOnly />
                  </td>
                  <td>
                    <strong>{h.alias}</strong>
                  </td>
                  <td className="mono subtle">
                    {h.username ?? '?'}@{h.host}
                    {h.port !== 22 ? `:${h.port}` : ''}
                  </td>
                  <td className="subtle small">{h.identityFile ? 'key' : 'agent'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Overzicht
// ---------------------------------------------------------------------------

export function ServersView(props: {
  state: StateSnapshot
  focus: { id: string; nonce: number } | null
  onOpenTerminal: (serverId: string) => void
  onOpenTinker: (siteId: string) => void
  onOpenArtisan: (siteId: string) => void
}) {
  const { state } = props
  const feedback = useFeedback()
  const [selected, setSelected] = useState<string | null>(() => state.data.servers[0]?.id ?? (state.data.sites.some((s) => s.serverId === LOCAL_SERVER_ID) ? LOCAL_SERVER_ID : null))
  const [query, setQuery] = useState('')
  const [serverForm, setServerForm] = useState<ServerDraft | null>(null)
  const [siteForm, setSiteForm] = useState<SiteDraft | null>(null)
  const [importing, setImporting] = useState(false)
  const [tests, setTests] = useState<Record<string, { busy: boolean; text?: string; ok?: boolean }>>({})

  useEffect(() => {
    if (props.focus) setSelected(props.focus.id)
  }, [props.focus?.nonce])

  const newServer = (): ServerDraft => ({ name: '', host: '', port: 22, username: 'forge', auth: { type: 'agent' }, mcpAccess: 'read' })
  const newSite = (serverId: string): SiteDraft => ({
    serverId,
    name: '',
    path: serverId === LOCAL_SERVER_ID ? '' : '/home/forge/',
    phpBinary: 'php',
    environment: serverId === LOCAL_SERVER_ID ? 'local' : 'production',
    mcpAccess: 'read'
  })

  const test = async (id: string) => {
    setTests((t) => ({ ...t, [id]: { busy: true } }))
    try {
      const r = await window.vonk.testServer(id)
      setTests((t) => ({ ...t, [id]: { busy: false, ok: r.exitCode === 0, text: (r.stdout + r.stderr).trim() } }))
    } catch (e) {
      setTests((t) => ({ ...t, [id]: { busy: false, ok: false, text: (e as Error).message } }))
    }
  }

  const removeServer = async (server: Server) => {
    const count = state.data.sites.filter((s) => s.serverId === server.id).length
    const ok = await feedback.confirm({
      title: `“${server.name}” verwijderen?`,
      message: count ? `Ook ${count} gekoppelde site${count > 1 ? 's' : ''} worden verwijderd.` : undefined,
      confirmLabel: 'Verwijderen',
      danger: true
    })
    if (!ok) return
    await window.vonk.deleteServer(server.id)
    setSelected(null)
    feedback.toast('Server verwijderd')
  }

  const removeSite = async (site: Site) => {
    if (await feedback.confirm({ title: `Site “${site.name}” verwijderen?`, confirmLabel: 'Verwijderen', danger: true })) {
      await window.vonk.deleteSite(site.id)
    }
  }

  const q = query.toLowerCase()
  const localSites = state.data.sites.filter((s) => s.serverId === LOCAL_SERVER_ID)
  const servers = state.data.servers.filter(
    (s) =>
      !q ||
      `${s.name} ${s.host} ${s.group ?? ''}`.toLowerCase().includes(q) ||
      state.data.sites.some((site) => site.serverId === s.id && site.name.toLowerCase().includes(q))
  )
  const groups = new Map<string, Server[]>()
  for (const s of [...servers].sort((a, b) => a.name.localeCompare(b.name))) {
    const g = s.group || 'Servers'
    groups.set(g, [...(groups.get(g) ?? []), s])
  }
  const groupNames = [...groups.keys()].sort((a, b) => (a === 'Servers' ? 1 : b === 'Servers' ? -1 : a.localeCompare(b)))

  const server = state.data.servers.find((s) => s.id === selected)
  const isLocal = selected === LOCAL_SERVER_ID
  const sites = state.data.sites.filter((s) => s.serverId === selected)
  const t = server ? tests[server.id] : undefined

  if (!state.data.servers.length && !localSites.length) {
    return (
      <div className="page">
        <Empty
          icon={<ServerIcon />}
          title="Nog geen servers"
          actions={
            <>
              <button className="btn" onClick={() => setImporting(true)}>
                <FileDown /> Importeren uit ~/.ssh/config
              </button>
              <button className="btn primary" onClick={() => setServerForm(newServer())}>
                <Plus /> Server toevoegen
              </button>
            </>
          }
        >
          Voeg je servers toe om snel te verbinden en tinker uit te voeren. Werk je lokaal? Voeg dan een{' '}
          <a href="#" onClick={(e) => (e.preventDefault(), setSiteForm(newSite(LOCAL_SERVER_ID)))}>
            lokale site
          </a>{' '}
          toe.
        </Empty>
        {serverForm && <ServerForm state={state} initial={serverForm} onClose={(s) => (setServerForm(null), s && setSelected(s.id))} />}
        {siteForm && <SiteForm state={state} initial={siteForm} onClose={() => (setSiteForm(null), setSelected(LOCAL_SERVER_ID))} />}
        {importing && <ImportSshConfig state={state} onClose={() => setImporting(false)} />}
      </div>
    )
  }

  return (
    <div className="split">
      <aside className="master">
        <div className="master-head">
          <div className="input-icon grow">
            <Search />
            <input className="input sm" placeholder="Servers en sites zoeken" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <MenuButton
            label={<Plus />}
            title="Toevoegen"
            size="sm"
            items={[
              { label: 'Server toevoegen', icon: <ServerIcon />, onSelect: () => setServerForm(newServer()) },
              { label: 'Lokale site toevoegen', icon: <Globe />, onSelect: () => setSiteForm(newSite(LOCAL_SERVER_ID)) },
              'separator',
              { label: 'Importeren uit ~/.ssh/config', icon: <FileDown />, onSelect: () => setImporting(true) }
            ]}
          />
        </div>
        <div className="master-list">
          {localSites.length > 0 && (!q || localSites.some((s) => s.name.toLowerCase().includes(q))) && (
            <button className={`list-item ${isLocal ? 'active' : ''}`} onClick={() => setSelected(LOCAL_SERVER_ID)}>
              <span className="icon-box">
                <Globe />
              </span>
              <div className="grow">
                <div className="title">Lokaal</div>
                <div className="sub">{localSites.length} site{localSites.length > 1 ? 's' : ''} op deze computer</div>
              </div>
            </button>
          )}
          {groupNames.map((g) => (
            <div key={g}>
              {(groupNames.length > 1 || g !== 'Servers') && <div className="list-group">{g}</div>}
              {groups.get(g)!.map((s) => {
                const count = state.data.sites.filter((x) => x.serverId === s.id).length
                return (
                  <button key={s.id} className={`list-item ${s.id === selected ? 'active' : ''}`} onClick={() => setSelected(s.id)}>
                    <span className="icon-box">
                      <ServerIcon />
                    </span>
                    <div className="grow">
                      <div className="title ellipsis">{s.name}</div>
                      <div className="sub ellipsis mono">
                        {s.username}@{s.host}
                      </div>
                    </div>
                    {count > 0 && <span className="subtle tiny">{count}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </aside>

      <section className="detail">
        {!server && !isLocal && (
          <Empty icon={<ServerIcon />} title="Kies een server">
            Selecteer links een server om de details en sites te zien.
          </Empty>
        )}

        {(server || isLocal) && (
          <div className="page-inner">
            <div className="page-header">
              <div className="grow">
                <h1>{server ? server.name : 'Lokaal'}</h1>
                <p className="muted mono small selectable">
                  {server ? `${server.username}@${server.host}${server.port !== 22 ? `:${server.port}` : ''}` : 'Sites op deze computer'}
                  {server?.group && <span className="badge" style={{ marginLeft: 8, fontFamily: 'var(--font)' }}>{server.group}</span>}
                </p>
              </div>
              {server && (
                <>
                  <button className="btn" onClick={() => test(server.id)} disabled={t?.busy}>
                    {t?.busy ? <span className="spinner" /> : null}
                    Verbinding testen
                  </button>
                  <button className="btn primary" onClick={() => props.onOpenTerminal(server.id)}>
                    <SquareTerminal /> Terminal
                  </button>
                  <MenuButton
                    items={[
                      { label: 'Openen in eigen terminal', icon: <ExternalLink />, onSelect: () => void window.vonk.openExternalSsh(server.id) },
                      {
                        label: 'SSH-commando kopiëren',
                        icon: <Copy />,
                        onSelect: () => void window.vonk.sshCommand(server.id).then((c) => feedback.copy(c, 'SSH-commando gekopieerd'))
                      },
                      'separator',
                      { label: 'Bewerken', icon: <Pencil />, onSelect: () => setServerForm(server) },
                      !!server.hostKeyFingerprint && {
                        label: 'Host key vergeten',
                        icon: <KeyRound />,
                        onSelect: async () => {
                          await window.vonk.resetHostKey(server.id)
                          feedback.toast('Host key vergeten; bij de volgende verbinding wordt de nieuwe key opgeslagen.', 'info')
                        }
                      },
                      'separator',
                      { label: 'Server verwijderen', icon: <Trash2 />, danger: true, onSelect: () => removeServer(server) }
                    ]}
                  />
                </>
              )}
            </div>

            {t?.text && (
              <div className={`callout ${t.ok ? 'ok' : 'danger'}`}>
                <pre className="selectable" style={{ whiteSpace: 'pre-wrap', fontSize: 12, flex: 1 }}>{t.text}</pre>
                {!t.ok && t.text.includes('Host key') && server && (
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      const ok = await feedback.confirm({
                        title: 'Nieuwe host key vertrouwen?',
                        message: 'Doe dit alleen als je zeker weet dat de server opnieuw is geïnstalleerd of de key bewust is gewijzigd.',
                        confirmLabel: 'Vertrouwen',
                        danger: true
                      })
                      if (ok) {
                        await window.vonk.resetHostKey(server.id)
                        void test(server.id)
                      }
                    }}
                  >
                    Nieuwe key vertrouwen
                  </button>
                )}
              </div>
            )}

            <div className="card">
              <div className="card-header">
                <h2 className="grow">Laravel-sites</h2>
                <button className="btn sm" onClick={() => setSiteForm(newSite(selected!))}>
                  <Plus /> Site toevoegen
                </button>
              </div>
              {sites.length === 0 ? (
                <div className="card-body subtle">Nog geen sites op deze server.</div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Site</th>
                      <th>Projectpad</th>
                      <th>Agents</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {sites.map((site) => (
                      <tr key={site.id}>
                        <td>
                          <div className="row">
                            <strong>{site.name}</strong>
                            <EnvBadge env={site.environment} />
                            {rollbackPolicy(site) === 'enforce' && (
                              <span className="subtle" title="Tinker draait altijd met rollback">
                                <Lock className="icon-12" />
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="mono subtle small selectable path" title={site.path}>{site.path}</td>
                        <td style={{ width: 140 }}>
                          <AccessSelect compact value={site.mcpAccess} onChange={(mcpAccess) => void window.vonk.saveSite({ ...site, mcpAccess })} />
                        </td>
                        <td className="actions">
                          <button className="btn sm ghost" title="Openen in Tinker" onClick={() => props.onOpenTinker(site.id)}>
                            <Zap /> Tinker
                          </button>
                          <MenuButton
                            size="sm"
                            items={[
                              { label: 'Artisan', icon: <SquareChevronRight />, onSelect: () => props.onOpenArtisan(site.id) },
                              'separator',
                              { label: 'Bewerken', icon: <Pencil />, onSelect: () => setSiteForm(site) },
                              { label: 'Verwijderen', icon: <Trash2 />, danger: true, onSelect: () => removeSite(site) }
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {server && (
              <div className="card">
                <div className="card-header">
                  <h2 className="grow">Verbinding</h2>
                  <button className="btn sm ghost" onClick={() => setServerForm(server)}>
                    <Pencil /> Bewerken
                  </button>
                </div>
                <div className="card-body">
                  <dl className="dl">
                    <dt>Host</dt>
                    <dd className="mono selectable">{server.host}</dd>
                    <dt>Poort</dt>
                    <dd className="mono">{server.port}</dd>
                    <dt>Gebruiker</dt>
                    <dd className="mono">{server.username}</dd>
                    <dt>Authenticatie</dt>
                    <dd>
                      {AUTH_LABEL[server.auth.type]}
                      {server.auth.type === 'key' && <span className="mono subtle small"> · {server.auth.keyPath}</span>}
                    </dd>
                    {server.jumpServerId && (
                      <>
                        <dt>Jump host</dt>
                        <dd>{state.data.servers.find((s) => s.id === server.jumpServerId)?.name ?? '—'}</dd>
                      </>
                    )}
                    <dt>Host key</dt>
                    <dd className="mono small subtle selectable">
                      {server.hostKeyFingerprint ? `SHA256:${server.hostKeyFingerprint}` : 'Nog niet verbonden'}
                    </dd>
                    <dt>Agents (shell)</dt>
                    <dd>{MCP_ACCESS_LABELS[server.mcpAccess]}</dd>
                    {server.notes && (
                      <>
                        <dt>Notities</dt>
                        <dd style={{ whiteSpace: 'pre-wrap' }}>{server.notes}</dd>
                      </>
                    )}
                  </dl>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {serverForm && <ServerForm state={state} initial={serverForm} onClose={(s) => (setServerForm(null), s && setSelected(s.id))} />}
      {siteForm && <SiteForm state={state} initial={siteForm} onClose={() => setSiteForm(null)} />}
      {importing && <ImportSshConfig state={state} onClose={() => setImporting(false)} />}
    </div>
  )
}
