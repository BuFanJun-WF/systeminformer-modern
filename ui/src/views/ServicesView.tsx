import { useEffect, useMemo, useState } from 'react'
import { MoreHorizontal, Package, Pause, Play, RotateCw, Square, X } from 'lucide-react'

import type { Column } from '../components/DataTable'
import { DataTable } from '../components/DataTable'
import { useConfirm } from '../components/Dialog'
import { Dropdown, type MenuItem } from '../components/Menu'
import { Button, Chip, EmptyState, Field, IconButton, Pill, SearchBox, SectionTitle } from '../components/primitives'
import { useToast } from '../components/Toast'
import { reportAction } from '../actions'
import { api } from '../api'
import { formatInteger } from '../format'
import { useDebouncedValue, usePolling } from '../hooks'
import { LOCALE, useT } from '../i18n'
import { useSettings } from '../settings'
import {
  SERVICE_ACCEPT_PAUSE_CONTINUE,
  SERVICE_ACCEPT_STOP,
  SERVICE_ACTIONS,
  SERVICE_STATE_PAUSED,
  SERVICE_STATE_RUNNING,
  SERVICE_STATE_STOPPED,
  SERVICE_TYPE_WIN32,
  type Service,
  type ServiceDetails,
} from '../types'
import { serviceStateLabel, serviceStateTone, startTypeLabel } from './labels'

type Kind = 'all' | 'win32' | 'drivers'
type StateFilter = 'all' | 'running' | 'stopped'

/** Services refresh slowly: enumerating them costs far more than processes. */
const SERVICE_INTERVAL_MS = 5000

export function ServicesView() {
  const t = useT()
  const toast = useToast()
  const confirm = useConfirm()
  const settings = useSettings()
  const locale = LOCALE[settings.language]
  const polling = usePolling(api.serviceSnapshot, Math.max(settings.interval, SERVICE_INTERVAL_MS))
  const services = useMemo(() => polling.data?.services ?? [], [polling.data])

  // Process names for the PIDs, refreshed in the background.
  const processNames = usePolling(async () => {
    const snapshot = await api.processSnapshot()

    return new Map(snapshot.processes.map((process) => [process.pid, process.name]))
  }, 10000)

  const [kind, setKind] = useState<Kind>('all')
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [query, setQuery] = useState('')
  const filter = useDebouncedValue(query.trim().toLowerCase(), 120)

  const rows = useMemo(
    () =>
      services.filter((service) => {
        const isDriver = (service.type & SERVICE_TYPE_WIN32) === 0
        const pidText = String(service.processId)

        if (kind === 'win32' && isDriver) return false
        if (kind === 'drivers' && !isDriver) return false
        if (stateFilter === 'running' && service.state !== SERVICE_STATE_RUNNING) return false
        if (stateFilter === 'stopped' && service.state !== SERVICE_STATE_STOPPED) return false
        if (
          filter &&
          !service.name.toLowerCase().includes(filter) &&
          !service.displayName.toLowerCase().includes(filter) &&
          !pidText.startsWith(filter)
        )
          return false

        return true
      }),
    [services, kind, stateFilter, filter],
  )

  const [selectedName, setSelectedName] = useState<string | null>(null)
  const selected = useMemo(
    () => services.find((service) => service.name === selectedName) ?? null,
    [services, selectedName],
  )
  const detailsPolling = usePolling(
    async () => ({ name: selectedName, value: await api.serviceDetails(selectedName as string) }),
    15000,
    selectedName !== null,
    [selectedName],
  )
  const details: ServiceDetails | null =
    detailsPolling.data && detailsPolling.data.name === selectedName ? detailsPolling.data.value : null

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedName(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const columns = useMemo<Column<Service>[]>(
    () => [
      {
        id: 'name',
        title: t('services.name'),
        sortValue: (service) => service.name,
        render: (service) => (
          <div className="min-w-0 leading-tight">
            <div className="truncate text-text">{service.name}</div>
            <div className="truncate text-xs text-muted">{service.displayName}</div>
          </div>
        ),
      },
      {
        id: 'pid',
        title: t('services.pid'),
        width: 84,
        align: 'right',
        sortValue: (service) => service.processId,
        render: (service) =>
          service.processId === 0 ? (
            <span className="text-muted">—</span>
          ) : (
            <span className="tnum" title={processNames.data?.get(service.processId)}>
              {service.processId}
            </span>
          ),
      },
      {
        id: 'state',
        title: t('services.state'),
        width: 108,
        sortValue: (service) => service.state,
        render: (service) => <Pill tone={serviceStateTone(service.state)}>{serviceStateLabel(service.state, t)}</Pill>,
      },
      {
        id: 'startType',
        title: t('services.startType'),
        width: 96,
        sortValue: (service) => service.startType,
        render: (service) => startTypeLabel(service.startType, t),
      },
      {
        id: 'account',
        title: t('services.account'),
        minWidth: 940,
        sortValue: (service) => service.account,
        render: (service) => (
          <span title={service.binaryPath ?? undefined}>
            {service.account?.replace(/^NT AUTHORITY\\/, '') || '—'}
          </span>
        ),
      },
    ],
    [t, processNames.data],
  )

  // ---- actions -------------------------------------------------------------

  async function control(action: 'start' | 'stop' | 'restart' | 'pause' | 'continue' | 'delete') {
    if (!selected) return

    const confirmations = {
      stop: t('services.confirmStop', { name: selected.displayName }),
      restart: t('services.confirmRestart', { name: selected.displayName }),
      start: t('services.confirmStart', { name: selected.displayName }),
      delete: t('services.confirmDelete', { name: selected.displayName }),
    } as const

    if (action !== 'pause' && action !== 'continue') {
      const confirmed = await confirm({
        title: t(`services.${action}` as 'services.start'),
        body: confirmations[action],
        confirmLabel: t(`services.${action}` as 'services.start'),
        danger: action === 'stop' || action === 'restart' || action === 'delete',
      })

      if (!confirmed) return
    }

    const messages = {
      start: t('services.started', { name: selected.name }),
      stop: t('services.stopRequested', { name: selected.name }),
      restart: t('services.restarted', { name: selected.name }),
      pause: t('services.paused', { name: selected.name }),
      continue: t('services.continued', { name: selected.name }),
      delete: t('services.deleted', { name: selected.name }),
    } as const

    const ok = await reportAction(() => api.serviceControl(selected.name, SERVICE_ACTIONS[action]), messages[action], toast, t)

    // Services change state asynchronously; the next refresh shows the result.
    if (ok) window.setTimeout(() => polling.refresh(), 800)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3 pb-2">
          <SearchBox
            className="w-64 max-w-full"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
            placeholder={t('services.searchPlaceholder')}
            aria-label={t('common.search')}
          />
          <Chip active={kind === 'all'} onClick={() => setKind('all')}>
            {t('common.all')}
          </Chip>
          <Chip active={kind === 'win32'} onClick={() => setKind('win32')}>
            {t('services.filterWin32')}
          </Chip>
          <Chip active={kind === 'drivers'} onClick={() => setKind('drivers')}>
            {t('services.filterDrivers')}
          </Chip>
          <span className="mx-1 h-4 w-px bg-line" />
          <Chip active={stateFilter === 'running'} onClick={() => setStateFilter(stateFilter === 'running' ? 'all' : 'running')}>
            {t('common.running')}
          </Chip>
          <Chip active={stateFilter === 'stopped'} onClick={() => setStateFilter(stateFilter === 'stopped' ? 'all' : 'stopped')}>
            {t('common.stopped')}
          </Chip>
          <span className="ml-auto text-xs text-muted">{formatInteger(rows.length, locale)}</span>
        </div>

        <div className="min-h-0 flex-1 px-3 pb-1">
          <DataTable
            ariaLabel={t('services.title')}
            columns={columns}
            rows={rows}
            rowKey={(service) => service.name}
            initialSort={{ key: 'name', direction: 'asc' }}
            rowHeight={38}
            selectedKey={selectedName}
            scrollToKey={selectedName}
            onRowClick={(service) => setSelectedName(service.name)}
            emptyState={<EmptyState>{t('common.empty')}</EmptyState>}
          />
        </div>
      </div>

      <ServicePanel
        service={selected}
        details={details}
        processName={selected ? processNames.data?.get(selected.processId) : undefined}
        onClose={() => setSelectedName(null)}
        onControl={control}
      />
    </div>
  )
}

interface PanelProps {
  service: Service | null
  details: ServiceDetails | null
  processName: string | undefined
  onClose: () => void
  onControl: (action: 'start' | 'stop' | 'restart' | 'pause' | 'continue' | 'delete') => void
}

function ServicePanel({ service, details, processName, onClose, onControl }: PanelProps) {
  const t = useT()

  if (!service) {
    return (
      <aside className="flex w-[340px] shrink-0 items-center justify-center border-l border-line bg-surface/60">
        <EmptyState icon={<Package className="size-7 opacity-50" />}>{t('services.selectHint')}</EmptyState>
      </aside>
    )
  }

  const running = service.state === SERVICE_STATE_RUNNING
  const paused = service.state === SERVICE_STATE_PAUSED
  const canStop = (service.acceptedControls & SERVICE_ACCEPT_STOP) !== 0
  const canPause = (service.acceptedControls & SERVICE_ACCEPT_PAUSE_CONTINUE) !== 0

  const moreItems: MenuItem[] = [
    { label: t('services.delete'), danger: true, onSelect: () => onControl('delete') },
  ]

  return (
    <aside className="flex w-[380px] shrink-0 flex-col border-l border-line bg-surface/70">
      <header className="flex items-start gap-3 px-4 pt-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-text" title={service.displayName}>
            {service.displayName}
          </h2>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
            <span className="truncate font-mono">{service.name}</span>
            <Pill tone={serviceStateTone(service.state)}>{serviceStateLabel(service.state, t)}</Pill>
          </div>
        </div>
        <IconButton title={t('common.close')} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-line px-4 pb-3">
        <Button variant="primary" icon={<Play className="size-3.5" />} disabled={service.state !== SERVICE_STATE_STOPPED} onClick={() => onControl('start')}>
          {t('services.start')}
        </Button>
        <Button icon={<Square className="size-3.5" />} disabled={!running || !canStop} onClick={() => onControl('stop')}>
          {t('services.stop')}
        </Button>
        <Button icon={<RotateCw className="size-3.5" />} disabled={!running || !canStop} onClick={() => onControl('restart')}>
          {t('services.restart')}
        </Button>
        <Button icon={<Pause className="size-3.5" />} disabled={!running || !canPause} onClick={() => onControl('pause')}>
          {t('services.pause')}
        </Button>
        <Button icon={<Play className="size-3.5" />} disabled={!paused} onClick={() => onControl('continue')}>
          {t('services.continue')}
        </Button>
        <Dropdown
          align="end"
          trigger={
            <Button aria-label={t('common.more')}>
              <MoreHorizontal className="size-4" />
            </Button>
          }
          items={moreItems}
        />
      </div>

      <div className="group min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-3">
        <section>
          <SectionTitle>{t('services.title')}</SectionTitle>
          <dl className="mt-1">
            <Field label={t('services.description')} value={details?.description} />
            <Field label={t('services.name')} value={service.name} mono copyable />
            <Field label={t('services.pid')} value={service.processId === 0 ? null : `${service.processId}${processName ? ` · ${processName}` : ''}`} />
            <Field label={t('services.startType')} value={startTypeLabel(details?.startType ?? service.startType, t)} />
            <Field label={t('services.binaryPath')} value={details?.binaryPath ?? service.binaryPath} mono copyable />
            <Field label={t('services.account')} value={details?.account ?? service.account} />
            <Field label={t('services.group')} value={details?.group ?? service.group} />
            <Field label={t('services.delayedAutoStart')} value={details?.delayedAutoStart === null || details?.delayedAutoStart === undefined ? null : details.delayedAutoStart ? t('common.yes') : t('common.no')} />
          </dl>
        </section>

        <section>
          <SectionTitle>{t('services.dependencies')}</SectionTitle>
          {details?.dependencies.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {details.dependencies.map((name) => (
                <Pill key={name} tone="accent">
                  {name}
                </Pill>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">{t('common.none')}</p>
          )}
        </section>
      </div>
    </aside>
  )
}
