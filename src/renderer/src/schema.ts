import { useCallback, useEffect, useState } from 'react'
import type { SiteSchema, Target } from '@shared/types'

const MAX_AGE = 24 * 60 * 60 * 1000
const memory = new Map<string, SiteSchema>()
const inflight = new Map<string, Promise<SiteSchema>>()

function load(siteId: string): SiteSchema | null {
  if (memory.has(siteId)) return memory.get(siteId)!
  try {
    const raw = localStorage.getItem(`vonk:schema:${siteId}`)
    if (raw) {
      const s = JSON.parse(raw) as SiteSchema
      memory.set(siteId, s)
      return s
    }
  } catch {
    /* kapotte cache: opnieuw ophalen */
  }
  return null
}

function fetchSchema(target: Target & { siteId: string }): Promise<SiteSchema> {
  const running = inflight.get(target.siteId)
  if (running) return running
  const p = window.vonk
    .introspect(target)
    .then((s) => {
      memory.set(target.siteId, s)
      try {
        localStorage.setItem(`vonk:schema:${target.siteId}`, JSON.stringify(s))
      } catch {
        /* te groot voor localStorage: alleen in het geheugen */
      }
      return s
    })
    .finally(() => inflight.delete(target.siteId))
  inflight.set(target.siteId, p)
  return p
}

/** Schema van een site voor autocomplete; haalt het op als het ontbreekt of ouder is dan een dag. */
export function useSiteSchema(target: Target | null) {
  const siteId = target?.siteId ?? null
  const [schema, setSchema] = useState<SiteSchema | null>(() => (siteId ? load(siteId) : null))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!target?.siteId) return
    setLoading(true)
    setError(null)
    try {
      setSchema(await fetchSchema({ ...target, siteId: target.siteId }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [target?.serverId, target?.siteId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!siteId) {
      setSchema(null)
      return
    }
    const cached = load(siteId)
    setSchema(cached)
    setError(null)
    if (!cached || Date.now() - cached.fetchedAt > MAX_AGE) void refresh()
  }, [siteId, refresh])

  return { schema, loading, error, refresh }
}
