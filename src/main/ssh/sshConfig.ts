import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { t } from '@shared/i18n'
import type { SshConfigHost } from '@shared/types'

interface Block {
  patterns: string[]
  opts: Record<string, string>
}

function parseBlocks(text: string): Block[] {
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
  return blocks
}

/** De opties (lowercase keys) die OpenSSH voor deze host zou gebruiken; eerste waarde wint. */
export function sshOptionsFor(text: string, alias: string): Record<string, string> {
  return optionsFor(parseBlocks(text), alias)
}

function optionsFor(blocks: Block[], alias: string): Record<string, string> {
  const toRegex = (pattern: string) =>
    new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$')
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

/**
 * Leest ~/.ssh/config en geeft de concrete (niet-wildcard) hosts terug.
 * Ondersteunt de meest gebruikte opties: HostName, User, Port, IdentityFile en Host * defaults.
 */
export function parseSshConfig(text: string): SshConfigHost[] {
  const blocks = parseBlocks(text)
  const optsFor = (alias: string) => optionsFor(blocks, alias)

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

function readConfigText(): string {
  const file = join(homedir(), '.ssh', 'config')
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

const ONE_PASSWORD_SOCK = '~/Library/Group Containers/2BUA8C4S2C.com.1password/t/agent.sock'

export interface AgentSocketInput {
  hosts: string[]
  env: NodeJS.ProcessEnv
  configText: string
  exists: (path: string) => boolean
  home: string
}

/**
 * Zoekt de SSH-agent-socket zoals OpenSSH dat doet: IdentityAgent uit ~/.ssh/config gaat voor SSH_AUTH_SOCK.
 * Sockets die niet bestaan worden overgeslagen; als laatste redmiddel proberen we de standaardsocket van 1Password.
 */
export function resolveAgentSocket(input: AgentSocketInput): string {
  const { hosts, env, configText, exists, home } = input
  const expand = (p: string) => (p.startsWith('~') ? home + p.slice(1) : p)
  const candidates: string[] = []
  for (const host of hosts) {
    const identityAgent = sshOptionsFor(configText, host).identityagent
    if (!identityAgent) continue
    if (identityAgent.toLowerCase() === 'none') throw new Error(t('IdentityAgent is set to "none" for {host} in ~/.ssh/config.', { host }))
    const fromEnv = identityAgent.match(/^\$\{?(\w+)\}?$/)?.[1] ?? (identityAgent === 'SSH_AUTH_SOCK' ? 'SSH_AUTH_SOCK' : undefined)
    const path = fromEnv ? env[fromEnv] : identityAgent
    if (path) candidates.push(expand(path))
    break
  }
  if (env.SSH_AUTH_SOCK) candidates.push(expand(env.SSH_AUTH_SOCK))
  candidates.push(expand(ONE_PASSWORD_SOCK))

  const unique = [...new Set(candidates)]
  const found = unique.find(exists)
  if (found) return found
  throw new Error(t('No SSH agent found. Tried: {paths}. Is your agent (e.g. 1Password) running?', { paths: unique.join(', ') }))
}

export function findAgentSocket(hosts: string[]): string {
  return resolveAgentSocket({ hosts, env: process.env, configText: readConfigText(), exists: existsSync, home: homedir() })
}
