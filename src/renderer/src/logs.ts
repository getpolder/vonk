/** Laravel-logregels parsen: `[2026-01-02 10:11:12] production.ERROR: bericht {context}` plus stacktrace-regels. */

export type LogLevel = 'debug' | 'info' | 'notice' | 'warning' | 'error' | 'critical' | 'alert' | 'emergency'

export const LEVELS: LogLevel[] = ['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency']

export interface LogEntry {
  id: number
  time: string
  env: string
  level: LogLevel | 'unknown'
  message: string
  /** Vervolgregels: context, stacktrace. */
  detail: string
}

const HEAD = /^\[(\d{4}-\d{2}-\d{2}[ T][0-9:.]+(?:[+-]\d{2}:?\d{2}|Z)?)\]\s+([\w-]+)\.([A-Za-z]+):\s?(.*)$/

let seq = 0

/**
 * Voegt nieuwe tekst toe aan bestaande regels. Regels vóór de eerste kop horen bij de laatste
 * bestaande regel (of worden een losse 'unknown'-regel als er nog niets is).
 */
export function parseLog(text: string, into: LogEntry[] = []): LogEntry[] {
  const out = into
  for (const line of text.split('\n')) {
    if (line === '') continue
    const m = HEAD.exec(line)
    if (m) {
      const level = m[3].toLowerCase()
      out.push({
        id: ++seq,
        time: m[1],
        env: m[2],
        level: (LEVELS as string[]).includes(level) ? (level as LogLevel) : 'unknown',
        message: m[4],
        detail: ''
      })
    } else if (out.length) {
      const last = out[out.length - 1]
      last.detail = last.detail ? `${last.detail}\n${line}` : line
    } else {
      out.push({ id: ++seq, time: '', env: '', level: 'unknown', message: line, detail: '' })
    }
  }
  return out
}

/** Minimaal niveau: 'warning' toont warning en zwaarder. */
export function atLeast(level: LogEntry['level'], min: LogLevel | 'all'): boolean {
  if (min === 'all') return true
  if (level === 'unknown') return false
  return LEVELS.indexOf(level) >= LEVELS.indexOf(min)
}

/** Context-JSON achter het bericht scheiden van de tekst (Laravel zet `{"exception":...}` erachter). */
export function splitMessage(message: string): { text: string; context: string } {
  const i = message.search(/\s[{[]"/)
  if (i === -1) return { text: message, context: '' }
  return { text: message.slice(0, i), context: message.slice(i + 1) }
}
