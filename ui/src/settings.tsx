import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

import { api, isTauri } from './api'
import { defaultLanguage, isLanguage, type Language } from './i18n'

export type Theme = 'system' | 'dark' | 'light'
export const THEMES: Theme[] = ['system', 'dark', 'light']
export const INTERVALS = [500, 1000, 2000, 5000] as const
export type Interval = (typeof INTERVALS)[number]
export type Backdrop = 'none' | 'mica' | 'acrylic'

interface Stored {
  theme: Theme
  language: Language
  interval: Interval
}

export interface Settings extends Stored {
  dark: boolean
  backdrop: Backdrop
  /** Null until the engine reports it. */
  elevated: boolean | null
  /** Logical processors; CPU shares are normalized by it. Null until known. */
  cores: number | null
  /** Engine version string, shown in the status bar. */
  engineVersion: string | null
  setTheme: (theme: Theme) => void
  setLanguage: (language: Language) => void
  setInterval: (interval: Interval) => void
  restartElevated: () => Promise<void>
}

const STORAGE_KEY = 'systeminformer-modern.settings'

function isTheme(value: unknown): value is Theme {
  return value === 'system' || value === 'dark' || value === 'light'
}

function isInterval(value: unknown): value is Interval {
  return typeof value === 'number' && (INTERVALS as readonly number[]).includes(value)
}

function load(): Stored {
  const defaults: Stored = { theme: 'system', language: defaultLanguage(), interval: 1000 }

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const saved = JSON.parse(raw) as Partial<Stored>

    return {
      theme: isTheme(saved.theme) ? saved.theme : defaults.theme,
      language: isLanguage(saved.language) ? saved.language : defaults.language,
      interval: isInterval(saved.interval) ? saved.interval : defaults.interval,
    }
  } catch {
    return defaults
  }
}

/** Follows the OS dark mode preference while the theme is "system". */
function useSystemDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => setDark(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return dark
}

const SettingsContext = createContext<Settings | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<Stored>(load)
  const [backdrop, setBackdrop] = useState<Backdrop>('none')
  const [elevated, setElevated] = useState<boolean | null>(null)
  const [cores, setCores] = useState<number | null>(null)
  const [engineVersion, setEngineVersion] = useState<string | null>(null)
  const systemDark = useSystemDark()
  const dark = stored.theme === 'dark' || (stored.theme === 'system' && systemDark)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
  }, [stored])

  // The CSS variables in index.css switch on these classes.
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', dark)
    root.classList.toggle('backdrop', backdrop !== 'none')
    root.lang = stored.language
  }, [dark, backdrop, stored.language])

  // The window theme drives the system backdrop and the title bar.
  useEffect(() => {
    if (isTauri) api.setTheme(stored.theme).catch(() => undefined)
  }, [stored.theme])

  useEffect(() => {
    api.platformInfo().then((info) => setBackdrop(info.backdrop as Backdrop)).catch(() => undefined)
    api.info().then((info) => {
      setElevated(info.elevated)
      setCores(info.cpu.logicalProcessors)
      setEngineVersion(info.version)
    }).catch(() => setElevated(false))
  }, [])

  const setTheme = useCallback((theme: Theme) => setStored((s) => ({ ...s, theme })), [])
  const setLanguage = useCallback((language: Language) => setStored((s) => ({ ...s, language })), [])
  const setIntervalSetting = useCallback(
    (interval: Interval) => setStored((s) => ({ ...s, interval })),
    [],
  )
  const restartElevated = useCallback(async () => {
    if (isTauri) await api.restartElevated()
  }, [])

  const value: Settings = {
    ...stored,
    dark,
    backdrop,
    elevated,
    cores,
    engineVersion,
    setTheme,
    setLanguage,
    setInterval: setIntervalSetting,
    restartElevated,
  }

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): Settings {
  const settings = useContext(SettingsContext)
  if (!settings) throw new Error('useSettings must be used inside <SettingsProvider>')
  return settings
}
