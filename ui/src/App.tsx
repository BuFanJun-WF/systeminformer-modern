import { useCallback, useEffect, useState } from 'react'
import { Activity, Languages, Layers, type LucideIcon, Monitor, Moon, Network, RefreshCw, ShieldAlert, ShieldCheck, Sun, SunMoon } from 'lucide-react'

import { isTauri } from './api'
import { INTERVALS, useSettings } from './settings'
import { LANGUAGE_NAMES, useT, type MessageKey } from './i18n'
import { Dropdown, type MenuItem } from './components/Menu'
import { Button, IconButton, Pill } from './components/primitives'
import { OverviewView } from './views/OverviewView'
import { ProcessesView } from './views/ProcessesView'
import { ServicesView } from './views/ServicesView'
import { NetworkView } from './views/NetworkView'

type ViewId = 'overview' | 'processes' | 'services' | 'network'

const VIEWS: { id: ViewId; title: MessageKey; icon: LucideIcon }[] = [
  { id: 'overview', title: 'nav.overview', icon: Activity },
  { id: 'processes', title: 'nav.processes', icon: Layers },
  { id: 'services', title: 'nav.services', icon: Monitor },
  { id: 'network', title: 'nav.network', icon: Network },
]

export function App() {
  const t = useT()
  const settings = useSettings()
  const [view, setView] = useState<ViewId>('overview')
  // A process another view wants to see (e.g. from the overview's top lists).
  const [focusPid, setFocusPid] = useState<number | null>(null)

  const openProcess = useCallback((pid: number) => {
    setFocusPid(pid)
    setView('processes')
  }, [])
  const consumeFocus = useCallback(() => setFocusPid(null), [])

  // Ctrl+F (or "/") moves to the search box of the current view.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA'
      const wanted = (event.ctrlKey && event.key.toLowerCase() === 'f') || (event.key === '/' && !typing)

      if (!wanted) return

      const input = document.querySelector<HTMLInputElement>('[data-search-input]')
      if (!input) return

      event.preventDefault()
      input.focus()
      input.select()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const intervalLabel = t(`settings.interval.${settings.interval}` as 'settings.interval.1000')
  const intervalItems: MenuItem[] = INTERVALS.map((ms) => ({
    label: t(`settings.interval.${ms}` as 'settings.interval.1000'),
    checked: ms === settings.interval,
    onSelect: () => settings.setInterval(ms),
  }))
  const themeItems: MenuItem[] = (['system', 'dark', 'light'] as const).map((theme) => ({
    label: t(`settings.theme.${theme}` as 'settings.theme.system'),
    checked: settings.theme === theme,
    onSelect: () => settings.setTheme(theme),
  }))
  const languageItems: MenuItem[] = (['zh-CN', 'en'] as const).map((language) => ({
    label: LANGUAGE_NAMES[language],
    checked: settings.language === language,
    onSelect: () => settings.setLanguage(language),
  }))

  return (
    <div className="flex h-full">
      <aside className="flex w-[212px] shrink-0 flex-col border-r border-line bg-surface-2/40 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
          <img src="/app-icon.png" alt="" className="size-8 rounded-lg shadow-sm" draggable={false} />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-semibold text-text">{t('app.title')}</div>
            <div className="text-[11px] text-muted">Modern</div>
          </div>
        </div>

        <nav className="flex flex-col gap-0.5 px-2">
          {VIEWS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              aria-current={view === item.id ? 'page' : undefined}
              className={`flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 ${
                view === item.id
                  ? 'bg-accent-soft font-medium text-accent-text'
                  : 'text-text-2 hover:bg-hover hover:text-text'
              }`}
            >
              <item.icon className="size-4 shrink-0" />
              <span className="truncate">{t(item.title)}</span>
            </button>
          ))}
        </nav>

        <div className="flex-1" />

        {settings.elevated === false && (
          <div className="mx-2 mb-2 rounded-xl border border-line bg-surface p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-text">
              <ShieldAlert className="size-4 text-warn" />
              {t('status.notElevated')}
            </div>
            <p className="mt-1 text-xs leading-5 text-muted">{t('status.elevationHint')}</p>
            <Button
              className="mt-2 w-full"
              icon={<ShieldCheck className="size-3.5" />}
              disabled={!isTauri}
              onClick={() => void settings.restartElevated()}
            >
              {t('status.restartElevated')}
            </Button>
          </div>
        )}
        {settings.elevated === true && (
          <div className="mx-4 mb-2">
            <Pill tone="ok">
              <ShieldCheck className="size-3" />
              {t('status.elevated')}
            </Pill>
          </div>
        )}

        <div className="flex items-center gap-1 border-t border-line px-2 py-2">
          <Dropdown
            trigger={
              <IconButton title={`${t('settings.theme')}: ${t(`settings.theme.${settings.theme}` as 'settings.theme.system')}`}>
                {settings.theme === 'dark' ? <Moon className="size-4" /> : settings.theme === 'light' ? <Sun className="size-4" /> : <SunMoon className="size-4" />}
              </IconButton>
            }
            items={themeItems}
          />
          <Dropdown
            trigger={
              <IconButton title={`${t('settings.language')}: ${LANGUAGE_NAMES[settings.language]}`}>
                <Languages className="size-4" />
              </IconButton>
            }
            items={languageItems}
          />
          <Dropdown
            align="end"
            trigger={
              <IconButton title={`${t('settings.interval')}: ${intervalLabel}`}>
                <RefreshCw className="size-4" />
              </IconButton>
            }
            items={intervalItems}
          />
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        {view === 'overview' && <OverviewView onOpenProcess={openProcess} />}
        {view === 'processes' && <ProcessesView focusPid={focusPid} onFocusConsumed={consumeFocus} />}
        {view === 'services' && <ServicesView />}
        {view === 'network' && <NetworkView />}
        <StatusBar />
      </main>
    </div>
  )
}

function StatusBar() {
  const t = useT()
  const settings = useSettings()

  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-line bg-surface-2/60 px-3 text-xs text-muted">
      {!isTauri && <Pill tone="warn">{t('status.demo')}</Pill>}
      {/* The app version comes from package.json; the engine reports its own. */}
      <span className="tnum font-medium text-text-2">v{__APP_VERSION__}</span>
      <span>
        {settings.engineVersion ? t('status.engine', { version: settings.engineVersion }) : t('app.loading')}
      </span>
      <span>
        {t('settings.interval')}: {t(`settings.interval.${settings.interval}` as 'settings.interval.1000')}
      </span>
      <span className="ml-auto truncate">{settings.backdrop === 'mica' ? 'Mica' : ''}</span>
    </footer>
  )
}
