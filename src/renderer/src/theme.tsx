import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { ThemePreference } from '@shared/types'

export type EffectiveTheme = 'light' | 'dark'

interface ThemeApi {
  preference: ThemePreference
  theme: EffectiveTheme
  setPreference: (p: ThemePreference) => void
}

const ThemeContext = createContext<ThemeApi>({ preference: 'system', theme: 'light', setPreference: () => {} })

export const useTheme = () => useContext(ThemeContext)

const media = window.matchMedia('(prefers-color-scheme: dark)')

function resolve(pref: ThemePreference): EffectiveTheme {
  if (pref === 'system') return media.matches ? 'dark' : 'light'
  return pref
}

export function ThemeProvider({ preference, children }: { preference: ThemePreference; children: ReactNode }) {
  const [systemDark, setSystemDark] = useState(media.matches)
  useEffect(() => {
    const on = () => setSystemDark(media.matches)
    media.addEventListener('change', on)
    return () => media.removeEventListener('change', on)
  }, [])
  const theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : resolve(preference)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  const setPreference = (p: ThemePreference) => void window.vonk.updateSettings({ theme: p })
  return <ThemeContext.Provider value={{ preference, theme, setPreference }}>{children}</ThemeContext.Provider>
}
