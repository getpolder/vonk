import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SshConfigHost } from '@shared/types'

/**
 * Leest ~/.ssh/config en geeft de concrete (niet-wildcard) hosts terug.
 * Ondersteunt de meest gebruikte opties: HostName, User, Port, IdentityFile en Host * defaults.
 */
export function parseSshConfig(text: string): SshConfigHost[] {
  interface Block {
    patterns: string[]
    opts: Record<string, string>
  }
  const blocks: Block[] = []
  let current: Block | null = null
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const m = line.match(/^(\S+)\s*(?:=\s*|\s+)(.+)$/)
    if (!m) continue
    const key = m[1].toLowerCase()
    const value = m[2].trim().replace(/^"(.*)"$/, '$1')
    if (key === 'host') {
      current = { patterns: value.split(/\s+/), opts: {} }
      blocks.push(current)
    } else if (key === 'match') {
      current = null // Match-blokken slaan we over
    } else if (current && !(key in current.opts)) {
      current.opts[key] = value
    }
  }

  const toRegex = (pattern: string) =>
    new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$')
  const optsFor = (alias: string): Record<string, string> => {
    const merged: Record<string, string> = {}
    for (const b of blocks) {
      const positive = b.patterns.filter((p) => !p.startsWith('!'))
      const negative = b.patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1))
      if (negative.some((p) => toRegex(p).test(alias))) continue
      if (!positive.some((p) => toRegex(p).test(alias))) continue
      for (const [k, v] of Object.entries(b.opts)) if (!(k in merged)) merged[k] = v
    }
    return merged
  }

  const hosts: SshConfigHost[] = []
  const seen = new Set<string>()
  for (const b of blocks) {
    for (const alias of b.patterns) {
      if (/[*?!]/.test(alias) || seen.has(alias)) continue
      seen.add(alias)
      const o = optsFor(alias)
      hosts.push({
        alias,
        host: (o.hostname ?? alias).replace(/%h/g, alias),
        port: o.port ? Number(o.port) : 22,
        username: o.user,
        identityFile: o.identityfile
      })
    }
  }
  return hosts
}

export function readSshConfig(): SshConfigHost[] {
  const file = join(homedir(), '.ssh', 'config')
  if (!existsSync(file)) return []
  return parseSshConfig(readFileSync(file, 'utf8'))
}
