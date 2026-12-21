import { ChevronDown, Globe, Search, Server as ServerIcon } from 'lucide-react'
import { useCallback, useRef, useState, type ReactNode } from 'react'
import type { StateSnapshot } from '@shared/api'
import { LOCAL_SERVER_ID, type Target } from '@shared/types'
import { t } from '@shared/i18n'
import { groupedTargets, targetKey } from '../state'
import { EnvDot, Popover } from '../ui'

/** Kiest één of meer sites (en bij shell ook servers) via een uitklappanel. */
export function TargetSelect(props: {
  state: StateSnapshot
  value: Target[]
  onChange: (t: Target[]) => void
  sitesOnly?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const anchor = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  const { state } = props
  const selected = new Set(props.value.map(targetKey))

  const toggle = (t: Target) => {
    const key = targetKey(t)
    props.onChange(selected.has(key) ? props.value.filter((v) => targetKey(v) !== key) : [...props.value, t])
  }

  const q = query.trim().toLowerCase()
  const groups = groupedTargets(state)
    .map((g) => {
      const serverMatch = g.server.name.toLowerCase().includes(q)
      return {
        ...g,
        serverVisible: !props.sitesOnly && g.server.id !== LOCAL_SERVER_ID && (!q || serverMatch),
        sites: g.sites.filter((s) => !q || serverMatch || s.name.toLowerCase().includes(q) || s.path.toLowerCase().includes(q))
      }
    })
    .filter((g) => g.sites.length || g.serverVisible)

  // Samenvatting op de knop
  const sites = props.value.map((t) => (t.siteId ? state.data.sites.find((s) => s.id === t.siteId) : undefined))
  const first = props.value[0]
  let summary: ReactNode = <span className="subtle">{props.sitesOnly ? t('Choose a site…') : t('Choose servers or sites…')}</span>
  if (props.value.length === 1 && first) {
    const site = sites[0]
    summary = site ? (
      <>
        <EnvDot env={site.environment} />
        <span className="ellipsis">{site.name}</span>
        <span className="subtle ellipsis">
          {site.serverId === LOCAL_SERVER_ID ? t('local') : state.data.servers.find((s) => s.id === site.serverId)?.name}
        </span>
      </>
    ) : (
      <>
        <ServerIcon size={14} />
        <span className="ellipsis">{state.data.servers.find((s) => s.id === first.serverId)?.name}</span>
      </>
    )
  } else if (props.value.length > 1) {
    const envs = [...new Set(sites.filter(Boolean).map((s) => s!.environment))]
    summary = (
      <>
        {envs.map((e) => (
          <EnvDot key={e} env={e} />
        ))}
        <span>{t('{n} targets', { n: props.value.length })}</span>
      </>
    )
  }

  return (
    <>
      <button ref={anchor} type="button" className="btn target-trigger" onClick={() => setOpen(!open)}>
        {summary}
        <ChevronDown size={14} className="chev" />
      </button>
      <Popover anchor={anchor} open={open} onClose={close} className="target-pop">
        <div className="search">
          <div className="input-icon">
            <Search />
            <input
              className="input sm"
              autoFocus
              placeholder={t('Search…')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="target-list">
          {!groups.length && <div className="subtle small" style={{ padding: 12 }}>{t('Nothing found.')}</div>}
          {groups.map((g) => (
            <div key={g.server.id}>
              {g.serverVisible ? (
                <label className="target-option">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={selected.has(targetKey({ serverId: g.server.id }))}
                    onChange={() => toggle({ serverId: g.server.id })}
                  />
                  <ServerIcon size={14} className="subtle" />
                  <span className="grow ellipsis" style={{ fontWeight: 500 }}>
                    {g.server.name}
                  </span>
                  <span className="subtle tiny">{t('server')}</span>
                </label>
              ) : (
                <div className="target-group-label">
                  {g.server.id === LOCAL_SERVER_ID ? <Globe size={12} /> : <ServerIcon size={12} />}
                  {g.server.name}
                </div>
              )}
              {g.sites.map((site) => (
                <label key={site.id} className={`target-option ${g.serverVisible ? 'indent' : ''}`}>
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={selected.has(targetKey({ serverId: site.serverId, siteId: site.id }))}
                    onChange={() => toggle({ serverId: site.serverId, siteId: site.id })}
                  />
                  <EnvDot env={site.environment} />
                  <span className="grow ellipsis">{site.name}</span>
                  <span className="subtle tiny mono ellipsis" style={{ maxWidth: 130 }}>
                    {site.path.split('/').filter(Boolean).slice(-2).join('/')}
                  </span>
                </label>
              ))}
            </div>
          ))}
        </div>
        <div className="footer">
          <span className="subtle tiny grow">{t('{n} selected', { n: props.value.length })}</span>
          <button className="btn sm ghost" disabled={!props.value.length} onClick={() => props.onChange([])}>
            {t('Clear')}
          </button>
          <button className="btn sm" onClick={close}>
            {t('Done')}
          </button>
        </div>
      </Popover>
    </>
  )
}
