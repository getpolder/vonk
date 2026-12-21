import { useCallback, useEffect, useState } from 'react'
import type { StateSnapshot } from '@shared/api'
import { t } from '@shared/i18n'
import { LOCAL_SERVER_ID, type Server, type Site, type Target } from '@shared/types'

export function useVonkState(): { state: StateSnapshot | null; refresh: () => Promise<void> } {
  const [state, setState] = useState<StateSnapshot | null>(null)
  const refresh = useCallback(async () => setState(await window.vonk.getState()), [])
  useEffect(() => {
    void refresh()
    const offState = window.vonk.on('state', () => void refresh())
    const offMcp = window.vonk.on('mcp-status', (mcp) => setState((s) => (s ? { ...s, mcp } : s)))
    return () => {
      offState()
      offMcp()
    }
  }, [refresh])
  return { state, refresh }
}

export function serverName(state: StateSnapshot, serverId: string): string {
  if (serverId === LOCAL_SERVER_ID) return t('Local')
  return state.data.servers.find((s) => s.id === serverId)?.name ?? '?'
}

export function targetKey(t: Target): string {
  return t.siteId ? `site:${t.siteId}` : `server:${t.serverId}`
}

export function targetLabel(state: StateSnapshot, t: Target): string {
  if (t.siteId) {
    const site = state.data.sites.find((s) => s.id === t.siteId)
    return site ? `${site.name} @ ${serverName(state, site.serverId)}` : '?'
  }
  return serverName(state, t.serverId)
}

/** Groepeert servers met hun sites; lokaal als eerste groep indien er lokale sites zijn. */
export function groupedTargets(state: StateSnapshot): { server: Pick<Server, 'id' | 'name' | 'group'>; sites: Site[] }[] {
  const groups: { server: Pick<Server, 'id' | 'name' | 'group'>; sites: Site[] }[] = []
  const localSites = state.data.sites.filter((s) => s.serverId === LOCAL_SERVER_ID)
  if (localSites.length) groups.push({ server: { id: LOCAL_SERVER_ID, name: t('Local') }, sites: localSites })
  for (const server of [...state.data.servers].sort((a, b) =>
    `${a.group ?? ''}${a.name}`.localeCompare(`${b.group ?? ''}${b.name}`)
  ))
    groups.push({ server, sites: state.data.sites.filter((s) => s.serverId === server.id) })
  return groups
}

export function usePersistent<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`vonk:${key}`)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  const set = useCallback(
    (v: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const next = typeof v === 'function' ? (v as (prev: T) => T)(prev) : v
        localStorage.setItem(`vonk:${key}`, JSON.stringify(next))
        return next
      })
    },
    [key]
  )
  return [value, set]
}
