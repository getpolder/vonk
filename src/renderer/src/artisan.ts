import { useCallback, useEffect, useState } from 'react'
import type { ArtisanCommand } from '@shared/artisan'
import type { Target } from '@shared/types'

/** Commandolijst per site, gecachet in localStorage en dagelijks ververst. */
interface Cached {
  commands: ArtisanCommand[]
  fetchedAt: number
}

const MAX_AGE = 24 * 60 * 60 * 1000
const memory = new Map<string, Cached>()
const inflight = new Map<string, Promise<Cached>>()

function load(siteId: string): Cached | null {
  if (memory.has(siteId)) return memory.get(siteId)!
  try {
    const raw = localStorage.getItem(`vonk:artisan-cmds:v2:${siteId}`)
    if (raw) {
      const c = JSON.parse(raw) as Cached
      memory.set(siteId, c)
      return c
    }
  } catch {
    /* opnieuw ophalen */
  }
  return null
}

function fetchCommands(target: Target & { siteId: string }): Promise<Cached> {
  const running = inflight.get(target.siteId)
  if (running) return running
  const p = window.vonk
    .artisanList(target)
    .then((commands) => {
      const c = { commands, fetchedAt: Date.now() }
      memory.set(target.siteId, c)
      try {
        localStorage.setItem(`vonk:artisan-cmds:v2:${target.siteId}`, JSON.stringify(c))
      } catch {
        /* alleen in het geheugen */
      }
      return c
    })
    .finally(() => inflight.delete(target.siteId))
  inflight.set(target.siteId, p)
  return p
}

export function useArtisanCommands(target: Target | null) {
  const siteId = target?.siteId ?? null
  const [commands, setCommands] = useState<ArtisanCommand[]>(() => (siteId ? (load(siteId)?.commands ?? []) : []))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!target?.siteId) return
    setLoading(true)
    setError(null)
    try {
      setCommands((await fetchCommands({ ...target, siteId: target.siteId })).commands)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [target?.serverId, target?.siteId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!siteId) return setCommands([])
    const cached = load(siteId)
    setCommands(cached?.commands ?? [])
    setError(null)
    if (!cached || Date.now() - cached.fetchedAt > MAX_AGE) void refresh()
  }, [siteId, refresh])

  return { commands, loading, error, refresh }
}

export { artisanSuggestions } from '@shared/artisan'
