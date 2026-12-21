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
import { t, tn } from '@shared/i18n'
import type { StateSnapshot } from '@shared/api'
import {
  LOCAL_SERVER_ID,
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

const rollbackHint = (policy: RollbackPolicy): string =>
  ({
    off: t('Rollback is off unless you turn it on.'),
    default: t('Rollback is on; running without rollback asks for confirmation.'),
    enforce: t(
      'Tinker always runs with rollback, also for agents. Applies to the database (default connection); mail, queues, cache and files are not rolled back.'
    )
  })[policy]

const ACCESS_KEYS: McpAccess[] = ['off', 'read', 'confirm', 'full']

const accessShort = (k: McpAccess): string =>
  ({ off: t('Off'), read: t('Read'), confirm: t('Confirm'), full: t('Full') })[k]

const accessLabel = (k: McpAccess): string =>
  ({
    off: t('Off — invisible to agents'),
    read: t('Read only — info, logs, SELECT queries'),
    confirm: t('Confirm — run after your approval'),
    full: t('Full — run without asking')
  })[k]

export function AccessSelect(props: { value: McpAccess; onChange: (v: McpAccess) => void; compact?: boolean }) {
  return (
    <select className={`input ${props.compact ? 'sm' : ''}`} value={props.value} onChange={(e) => props.onChange(e.target.value as McpAccess)}>
      {ACCESS_KEYS.map((k) => (
        <option key={k} value={k}>
          {props.compact ? accessShort(k) : accessLabel(k)}
        </option>
      ))}
    </select>
  )
}

const authLabel = (type: Server['auth']['type']): string =>
  ({ agent: t('SSH agent'), key: t('Private key'), password: t('Password') })[type]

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
    if (!d.name.trim() || !d.host.trim() || !d.username.trim()) return setError(t('Name, host and user are required.'))
    setBusy(true)
    try {
      const saved = await window.vonk.saveServer(d, { password, passphrase })
      feedback.toast(d.id ? t('Server updated') : t('Server added'))
      props.onClose(saved)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={d.id ? t('Edit server') : t('Add server')}
      description={t('SSH connection details. Passwords and passphrases are stored encrypted in your system keychain.')}
      icon={<ServerIcon />}
      onClose={() => props.onClose()}
      footer={
        <>
          {error && <span className="danger-text small grow">{error}</span>}
          <button className="btn" onClick={() => props.onClose()}>
            {t('Cancel')}
          </button>
          <button className="btn primary" disabled={busy} onClick={save}>
            {d.id ? t('Save') : t('Add')}
          </button>
        </>
      }
    >
      <form className="form-grid" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label={t('Name')} className="span-2">
          <input className="input" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="web-01" autoFocus />
        </Field>
        <Field label="Host">
          <input className="input mono" value={d.host} onChange={(e) => setD({ ...d, host: e.target.value })} placeholder={t('1.2.3.4 or host.example.com')} />
        </Field>
        <div className="field-row">
          <Field label={t('User')} className="grow">
            <input className="input mono" value={d.username} onChange={(e) => setD({ ...d, username: e.target.value })} />
          </Field>
          <Field label={t('Port')}>
            <input className="input mono" style={{ width: 72 }} type="number" value={d.port} onChange={(e) => setD({ ...d, port: Number(e.target.value) || 22 })} />
          </Field>
        </div>
        <Field label={t('Authentication')} className="span-2">
          <Segmented
            value={d.auth.type}
            onChange={(type) => setD({ ...d, auth: type === 'key' ? { type, keyPath: '~/.ssh/id_ed25519' } : { type } })}
            options={[
              { value: 'agent', label: t('SSH agent') },
              { value: 'key', label: t('Private key') },
              { value: 'password', label: t('Password') }
            ]}
          />
        </Field>
        {d.auth.type === 'agent' && (
          <div className="span-2 subtle small">{t('Uses the keys loaded in your SSH agent (recommended).')}</div>
        )}
        {d.auth.type === 'key' && (
          <>
            <Field label={t('Path to private key')}>
              <input className="input mono" value={d.auth.keyPath} onChange={(e) => setD({ ...d, auth: { type: 'key', keyPath: e.target.value } })} />
            </Field>
            <Field label={t('Passphrase')} hint={stored?.passphrase ? t('Saved; leave empty to keep') : t('Optional')}>
              <input className="input" type="password" value={passphrase ?? ''} onChange={(e) => setPassphrase(e.target.value)} />
            </Field>
          </>
        )}
        {d.auth.type === 'password' && (
          <Field label={t('Password')} className="span-2" hint={stored?.password ? t('Saved; leave empty to keep') : undefined}>
            <input className="input" type="password" value={password ?? ''} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        <details className="disclosure span-2" open={!!(d.group || d.jumpServerId || d.notes)}>
          <summary>
            <ChevronRight /> {t('Advanced')}
          </summary>
          <div className="disclosure-body form-grid">
            <Field label={t('Group')} hint={t('E.g. client or environment')}>
              <input className="input" value={d.group ?? ''} onChange={(e) => setD({ ...d, group: e.target.value || undefined })} />
            </Field>
            <Field label={t('Jump host')} hint={t('Connect through a bastion server')}>
              <select className="input" value={d.jumpServerId ?? ''} onChange={(e) => setD({ ...d, jumpServerId: e.target.value || undefined })}>
                <option value="">{t('None')}</option>
                {props.state.data.servers
                  .filter((s) => s.id !== d.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={t('Agents: shell on this server')} className="span-2">
              <AccessSelect value={d.mcpAccess} onChange={(mcpAccess) => setD({ ...d, mcpAccess })} />
            </Field>
            <Field label={t('Notes')} className="span-2">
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
    if (!d.name.trim() || !d.path.trim()) return setError(t('Name and project path are required.'))
    await window.vonk.saveSite(d)
    feedback.toast(d.id ? t('Site updated') : t('Site added'))
    props.onClose()
  }

  return (
    <Dialog
      title={d.id ? t('Edit site') : t('Add Laravel site')}
      description={t('A Laravel project on this server. Tinker and Artisan run in this folder.')}
      icon={<Globe />}
      onClose={props.onClose}
      footer={
        <>
          {error && <span className="danger-text small grow">{error}</span>}
          <button className="btn" onClick={props.onClose}>
            {t('Cancel')}
          </button>
          <button className="btn primary" onClick={save}>
            {d.id ? t('Save') : t('Add')}
          </button>
        </>
      }
    >
      <form className="form-grid" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label={t('Name')}>
          <input className="input" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="shop.nl" autoFocus />
        </Field>
        <Field label={t('Server')}>
          <select className="input" value={d.serverId} onChange={(e) => setD({ ...d, serverId: e.target.value })}>
            <option value={LOCAL_SERVER_ID}>{t('Local (this computer)')}</option>
            {props.state.data.servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('Project path')} className="span-2" hint={t('The folder containing artisan, e.g. {path}', { path: '/home/forge/shop.nl/current' })}>
          <div className="field-row">
            <input className="input mono grow" value={d.path} onChange={(e) => setD({ ...d, path: e.target.value })} />
            <button type="button" className="btn" onClick={detect} disabled={checking || !d.path}>
              {checking ? <span className="spinner" /> : null}
              {t('Check')}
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
                <span className="mono selectable">{output || t('No output')}</span>
                {permission && (
                  <p className="check-hint">
                    {server
                      ? t(
                          'The SSH user ({user}) cannot write to the storage folder of this site. Log in as the site’s user, otherwise Tinker can create cache files that the site itself can no longer overwrite.',
                          { user: server.username }
                        )
                      : t(
                          'The SSH user cannot write to the storage folder of this site. Log in as the site’s user, otherwise Tinker can create cache files that the site itself can no longer overwrite.'
                        )}
                  </p>
                )}
              </div>
            </div>
          )
        })()}
        <Field label={t('Environment')} className="span-2">
          <Segmented
            value={d.environment}
            onChange={(environment) => setD({ ...d, environment })}
            options={[
              { value: 'production', label: t('Production') },
              { value: 'staging', label: t('Staging') },
              { value: 'development', label: t('Development') },
              { value: 'local', label: t('Local') }
            ]}
          />
        </Field>
        <Field
          label={t('Rollback in Tinker')}
          className="span-2"
          hint={rollbackHint(rollbackPolicy(d))}
        >
          <Segmented
            value={rollbackPolicy(d)}
            onChange={(rollback) => setD({ ...d, rollback })}
            options={[
              { value: 'off', label: t('Off by default') },
              { value: 'default', label: t('On by default') },
              { value: 'enforce', label: t('Always') }
            ]}
          />
        </Field>
        <Field label={t('Agent access (MCP)')} className="span-2">
          <AccessSelect value={d.mcpAccess} onChange={(mcpAccess) => setD({ ...d, mcpAccess })} />
        </Field>
        <details className="disclosure span-2" open={d.phpBinary !== 'php' || !!d.notes}>
          <summary>
            <ChevronRight /> {t('Advanced')}
          </summary>
          <div className="disclosure-body form-grid">
            <Field label={t('PHP binary')} hint={t('E.g. php8.3 or /usr/bin/php8.3')}>
              <input className="input mono" value={d.phpBinary} onChange={(e) => setD({ ...d, phpBinary: e.target.value })} />
            </Field>
            <div />
            <Field label={t('Notes for agents')} className="span-2" hint={t('E.g. ‘queues run via Horizon’')}>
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
    feedback.toast(tn(n, '{n} server imported', '{n} servers imported'))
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
      title={t('Import from {file}', { file: '~/.ssh/config' })}
      description={t('Hosts that are already in Vonk are not shown.')}
      icon={<FileDown />}
      onClose={props.onClose}
      footer={
        <>
          {hosts && hosts.length > 0 && (
            <button className="btn ghost" onClick={() => setSelected(new Set(selected.size === hosts.length ? [] : hosts.map((h) => h.alias)))}>
              {selected.size === hosts.length ? t('Select none') : t('Select all')}
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>
            {t('Cancel')}
          </button>
          <button className="btn primary" disabled={!selected.size} onClick={doImport}>
            {t('Import')}{selected.size ? ` (${selected.size})` : ''}
          </button>
        </>
      }
    >
      {hosts === null && <div className="row subtle"><span className="spinner" /> {t('Loading…')}</div>}
      {hosts?.length === 0 && <div className="subtle">{t('No new hosts found.')}</div>}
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
    setTests((prev) => ({ ...prev, [id]: { busy: true } }))
    try {
      const r = await window.vonk.testServer(id)
      setTests((prev) => ({ ...prev, [id]: { busy: false, ok: r.exitCode === 0, text: (r.stdout + r.stderr).trim() } }))
    } catch (e) {
      setTests((prev) => ({ ...prev, [id]: { busy: false, ok: false, text: (e as Error).message } }))
    }
  }

  const removeServer = async (server: Server) => {
    const count = state.data.sites.filter((s) => s.serverId === server.id).length
    const ok = await feedback.confirm({
      title: t('Delete “{name}”?', { name: server.name }),
      message: count ? tn(count, 'Its {n} linked site will also be deleted.', 'Its {n} linked sites will also be deleted.') : undefined,
      confirmLabel: t('Delete'),
      danger: true
    })
    if (!ok) return
    await window.vonk.deleteServer(server.id)
    setSelected(null)
    feedback.toast(t('Server deleted'))
  }

  const removeSite = async (site: Site) => {
    if (await feedback.confirm({ title: t('Delete site “{name}”?', { name: site.name }), confirmLabel: t('Delete'), danger: true })) {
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
  const ts = server ? tests[server.id] : undefined

  if (!state.data.servers.length && !localSites.length) {
    return (
      <div className="page">
        <Empty
          icon={<ServerIcon />}
          title={t('No servers yet')}
          actions={
            <>
              <button className="btn" onClick={() => setImporting(true)}>
                <FileDown /> {t('Import from {file}', { file: '~/.ssh/config' })}
              </button>
              <button className="btn primary" onClick={() => setServerForm(newServer())}>
                <Plus /> {t('Add server')}
              </button>
            </>
          }
        >
          {t('Add your servers to connect quickly and run Tinker.')}{' '}
          <a href="#" onClick={(e) => (e.preventDefault(), setSiteForm(newSite(LOCAL_SERVER_ID)))}>
            {t('Working locally? Add a local site.')}
          </a>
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
            <input className="input sm" placeholder={t('Search servers and sites')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <MenuButton
            label={<Plus />}
            title={t('Add')}
            size="sm"
            items={[
              { label: t('Add server'), icon: <ServerIcon />, onSelect: () => setServerForm(newServer()) },
              { label: t('Add local site'), icon: <Globe />, onSelect: () => setSiteForm(newSite(LOCAL_SERVER_ID)) },
              'separator',
              { label: t('Import from {file}', { file: '~/.ssh/config' }), icon: <FileDown />, onSelect: () => setImporting(true) }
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
                <div className="title">{t('Local')}</div>
                <div className="sub">{tn(localSites.length, '{n} site on this computer', '{n} sites on this computer')}</div>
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
          <Empty icon={<ServerIcon />} title={t('Choose a server')}>
            {t('Select a server on the left to see its details and sites.')}
          </Empty>
        )}

        {(server || isLocal) && (
          <div className="page-inner">
            <div className="page-header">
              <div className="grow">
                <h1>{server ? server.name : t('Local')}</h1>
                <p className="muted mono small selectable">
                  {server ? `${server.username}@${server.host}${server.port !== 22 ? `:${server.port}` : ''}` : t('Sites on this computer')}
                  {server?.group && <span className="badge" style={{ marginLeft: 8, fontFamily: 'var(--font)' }}>{server.group}</span>}
                </p>
              </div>
              {server && (
                <>
                  <button className="btn" onClick={() => test(server.id)} disabled={ts?.busy}>
                    {ts?.busy ? <span className="spinner" /> : null}
                    {t('Test connection')}
                  </button>
                  <button className="btn primary" onClick={() => props.onOpenTerminal(server.id)}>
                    <SquareTerminal /> Terminal
                  </button>
                  <MenuButton
                    items={[
                      { label: t('Open in your own terminal'), icon: <ExternalLink />, onSelect: () => void window.vonk.openExternalSsh(server.id) },
                      {
                        label: t('Copy SSH command'),
                        icon: <Copy />,
                        onSelect: () => void window.vonk.sshCommand(server.id).then((c) => feedback.copy(c, t('SSH command copied')))
                      },
                      'separator',
                      { label: t('Edit'), icon: <Pencil />, onSelect: () => setServerForm(server) },
                      !!server.hostKeyFingerprint && {
                        label: t('Forget host key'),
                        icon: <KeyRound />,
                        onSelect: async () => {
                          await window.vonk.resetHostKey(server.id)
                          feedback.toast(t('Host key forgotten; the new key will be saved on the next connection.'), 'info')
                        }
                      },
                      'separator',
                      { label: t('Delete server'), icon: <Trash2 />, danger: true, onSelect: () => removeServer(server) }
                    ]}
                  />
                </>
              )}
            </div>

            {ts?.text && (
              <div className={`callout ${ts.ok ? 'ok' : 'danger'}`}>
                <pre className="selectable" style={{ whiteSpace: 'pre-wrap', fontSize: 12, flex: 1 }}>{ts.text}</pre>
                {!ts.ok && ts.text.includes('Host key') && server && (
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      const ok = await feedback.confirm({
                        title: t('Trust new host key?'),
                        message: t('Only do this if you are sure the server was reinstalled or the key was changed on purpose.'),
                        confirmLabel: t('Trust'),
                        danger: true
                      })
                      if (ok) {
                        await window.vonk.resetHostKey(server.id)
                        void test(server.id)
                      }
                    }}
                  >
                    {t('Trust new key')}
                  </button>
                )}
              </div>
            )}

            <div className="card">
              <div className="card-header">
                <h2 className="grow">{t('Laravel sites')}</h2>
                <button className="btn sm" onClick={() => setSiteForm(newSite(selected!))}>
                  <Plus /> {t('Add site')}
                </button>
              </div>
              {sites.length === 0 ? (
                <div className="card-body subtle">{t('No sites on this server yet.')}</div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('Site')}</th>
                      <th>{t('Project path')}</th>
                      <th>{t('Agents')}</th>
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
                              <span className="subtle" title={t('Tinker always runs with rollback')}>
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
                          <button className="btn sm ghost" title={t('Open in Tinker')} onClick={() => props.onOpenTinker(site.id)}>
                            <Zap /> Tinker
                          </button>
                          <MenuButton
                            size="sm"
                            items={[
                              { label: 'Artisan', icon: <SquareChevronRight />, onSelect: () => props.onOpenArtisan(site.id) },
                              'separator',
                              { label: t('Edit'), icon: <Pencil />, onSelect: () => setSiteForm(site) },
                              { label: t('Delete'), icon: <Trash2 />, danger: true, onSelect: () => removeSite(site) }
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
                  <h2 className="grow">{t('Connection')}</h2>
                  <button className="btn sm ghost" onClick={() => setServerForm(server)}>
                    <Pencil /> {t('Edit')}
                  </button>
                </div>
                <div className="card-body">
                  <dl className="dl">
                    <dt>Host</dt>
                    <dd className="mono selectable">{server.host}</dd>
                    <dt>{t('Port')}</dt>
                    <dd className="mono">{server.port}</dd>
                    <dt>{t('User')}</dt>
                    <dd className="mono">{server.username}</dd>
                    <dt>{t('Authentication')}</dt>
                    <dd>
                      {authLabel(server.auth.type)}
                      {server.auth.type === 'key' && <span className="mono subtle small"> · {server.auth.keyPath}</span>}
                    </dd>
                    {server.jumpServerId && (
                      <>
                        <dt>{t('Jump host')}</dt>
                        <dd>{state.data.servers.find((s) => s.id === server.jumpServerId)?.name ?? '—'}</dd>
                      </>
                    )}
                    <dt>{t('Host key')}</dt>
                    <dd className="mono small subtle selectable">
                      {server.hostKeyFingerprint ? `SHA256:${server.hostKeyFingerprint}` : t('Not connected yet')}
                    </dd>
                    <dt>{t('Agents (shell)')}</dt>
                    <dd>{accessLabel(server.mcpAccess)}</dd>
                    {server.notes && (
                      <>
                        <dt>{t('Notes')}</dt>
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
