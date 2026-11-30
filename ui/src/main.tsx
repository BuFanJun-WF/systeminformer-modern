import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'
import { App } from './App'
import { ConfirmDialogProvider } from './components/Dialog'
import { ContextMenuProvider } from './components/Menu'
import { ToastProvider } from './components/Toast'
import { I18nProvider } from './i18n'
import { SettingsProvider, useSettings } from './settings'

function Root() {
  const { language } = useSettings()

  return (
    <I18nProvider language={language}>
      <ContextMenuProvider>
        <ConfirmDialogProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </ConfirmDialogProvider>
      </ContextMenuProvider>
    </I18nProvider>
  )
}

const container = document.getElementById('root')

if (!container) throw new Error('index.html has no #root element')

createRoot(container).render(
  <StrictMode>
    <SettingsProvider>
      <Root />
    </SettingsProvider>
  </StrictMode>,
)
