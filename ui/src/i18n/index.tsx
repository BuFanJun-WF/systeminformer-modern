import { createContext, useCallback, useContext, type ReactNode } from 'react'

import { en } from './en'
import { zhCN, type Dict } from './zh-CN'

export type Language = 'zh-CN' | 'en'
export type MessageKey = keyof Dict

const DICTIONARIES: Record<Language, Dict> = { 'zh-CN': zhCN, en }

/** Replaces {name} placeholders in a message. */
function interpolate(message: string, params?: Record<string, string | number>): string {
  if (!params) return message

  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  )
}

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string

const I18nContext = createContext<Translate>(() => {
  throw new Error('useT must be used inside <I18nProvider>')
})

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  const t = useCallback<Translate>(
    (key, params) => interpolate(DICTIONARIES[language][key] ?? key, params),
    [language],
  )

  return <I18nContext.Provider value={t}>{children}</I18nContext.Provider>
}

export function useT(): Translate {
  return useContext(I18nContext)
}

export function defaultLanguage(): Language {
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

export function isLanguage(value: unknown): value is Language {
  return value === 'zh-CN' || value === 'en'
}

export const LOCALE: Record<Language, string> = { 'zh-CN': 'zh-CN', en: 'en-GB' }

export const LANGUAGE_NAMES: Record<Language, string> = { 'zh-CN': '简体中文', en: 'English' }
