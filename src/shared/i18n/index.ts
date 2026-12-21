/**
 * Minimal i18n: English is the source text, other languages are dictionaries keyed by that text.
 * Used by both the main process and the renderer. A missing translation falls back to English.
 *
 *   t('Run')                      → "Uitvoeren" (nl)
 *   t('{n} sites', { n: 3 })      → "3 sites"
 */
import { nl } from './nl'

export type Language = 'en' | 'nl'
export const LANGUAGES: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'nl', label: 'Nederlands' }
]
export const DEFAULT_LANGUAGE: Language = 'en'

const DICTIONARIES: Record<Language, Record<string, string>> = { en: {}, nl }

let current: Language = DEFAULT_LANGUAGE
const listeners = new Set<(lang: Language) => void>()

export function setLanguage(lang: Language | undefined): void {
  const next = lang && lang in DICTIONARIES ? lang : DEFAULT_LANGUAGE
  if (next === current) return
  current = next
  for (const fn of listeners) fn(next)
}

export function getLanguage(): Language {
  return current
}

export function onLanguageChange(fn: (lang: Language) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Locale for dates and numbers. */
export function locale(): string {
  return current === 'nl' ? 'nl-NL' : 'en-GB'
}

export function t(text: string, vars?: Record<string, string | number>): string {
  const out = DICTIONARIES[current][text] ?? text
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out
}

/** Singular/plural: tn(n, '{n} site', '{n} sites'). */
export function tn(n: number, one: string, other: string, vars?: Record<string, string | number>): string {
  return t(n === 1 ? one : other, { n, ...vars })
}

/** For tests: all keys of a dictionary. */
export function _dictionary(lang: Language): Record<string, string> {
  return DICTIONARIES[lang]
}
