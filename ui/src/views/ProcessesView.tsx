import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { Lock, ShieldCheck } from 'lucide-react'

import type { Column } from '../components/DataTable'
import { DataTable } from '../components/DataTable'
import { useConfirm } from '../components/Dialog'
import { useContextMenu } from '../components/Menu'
import { Avatar, DataBar, EmptyState, Pill, SearchBox, usageTone } from '../components/primitives'
import { useToast } from '../components/Toast'
import { reportAction } from '../actions'
import { api } from '../api'
import { cpuShare, formatBytes, formatPercent, formatRate } from '../format'
import { copyText, useDebouncedValue, usePolling } from '../hooks'
import { useT } from '../i18n'
import { useSettings } from '../settings'
import { PRIORITIES, type Process } from '../types'
import { priorityLabel } from './labels'
import { ProcessDetails } from './ProcessDetails'

interface Props {
  /** A PID another view asked to select; cleared through `onFocusConsumed`. */
  focusPid: number | null
  onFocusConsumed: () => void
}

/** The process list: one snapshot per refresh, filterable, sortable, with a details panel. */
export function ProcessesView({ focusPid, onFocusConsumed }: Props) {
  const t = useT()
  const toast = useToast()
  const confirm = useConfirm()
  const menu = useContextMenu()
  const settings = useSettings()
  const polling = usePolling(api.processSnapshot, settings.interval)
  const { data: snapshot, error } = polling

  // The idle process is a bookkeeping entry (PID 0); it is hidden by default.
  const processes = useMemo(
    () => (snapshot?.processes ?? []).filter((process) => process.pid !== 0),
    [snapshot],
  )
  const cores = settings.cores ?? 1
  const maxMemory = useMemo(
    () => Math.max(1, ...processes.map((process) => process.privateBytes)),
    [processes],
  )

  const [query, setQuery] = useState('')
  const filter = useDebouncedValue(query.trim().toLowerCase(), 120)
  const rows = useMemo(() => {
    if (!filter) return processes

    return processes.filter(
      (process) =>
        process.name.toLowerCase().includes(filter) ||
        String(process.pid).startsWith(filter) ||
        (process.user?.toLowerCase().includes(filter) ?? false) ||
        (process.path?.toLowerCase().includes(filter) ?? false),
    )
  }, [processes, filter])

  const [selectedPid, setSelectedPid] = useState<number | null>(null)
  const selected = useMemo(
    () => processes.find((process) => process.pid === selectedPid) ?? null,
    [processes, selectedPid],
  )

  useEffect(() => {
    if (focusPid === null) return
    setSelectedPid(focusPid)
    onFocusConsumed()
  }, [focusPid, onFocusConsumed])

  // Escape clears the selection.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedPid(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const columns = useMemo<Column<Process>[]>(
    () => [
      {
        id: 'name',
        title: t('processes.name'),
        sortValue: (process) => process.name,
        render: (process) => (
          <span className="flex items-center gap-2">
            <Avatar name={process.name} size={20} />
            <span className="truncate text-text">{process.name}</span>
            {process.elevated === true && (
              <ShieldCheck className="size-3.5 shrink-0 text-warn" aria-label={t('processes.elevated')}>
                <title>{t('processes.elevated')}</title>
              </ShieldCheck>
            )}
            {process.protected === true && (
              <Lock className="size-3.5 shrink-0 text-muted" aria-label={t('processes.protected')}>
                <title>{t('processes.protected')}</title>
              </Lock>
            )}
          </span>
        ),
      },
      {
        id: 'pid',
        title: t('processes.pid'),
        width: 72,
        align: 'right',
        sortValue: (process) => process.pid,
        render: (process) => <span className="tnum">{process.pid}</span>,
      },
      {
        id: 'user',
        title: t('processes.user'),
        width: 150,
        minWidth: 960,
        sortValue: (process) => process.user,
        render: (process) => <span title={process.user ?? undefined}>{process.user ?? '—'}</span>,
      },
      {
        id: 'cpu',
        title: t('processes.cpu'),
        width: 96,
        align: 'right',
        sortValue: (process) => process.cpu,
        render: (process) => {
          const share = cpuShare(process.cpu, cores)

          return (
            <DataBar
              fraction={share ?? 0}
              tone={usageTone(share ?? 0)}
              title={share === null ? undefined : `${share.toFixed(4)} × ${t('overview.cores', { count: cores })}`}
            >
              {formatPercent(share, 1)}
            </DataBar>
          )
        },
      },
      {
        id: 'memory',
        title: t('processes.memory'),
        width: 104,
        align: 'right',
        sortValue: (process) => process.privateBytes,
        render: (process) => (
          <DataBar fraction={process.privateBytes / maxMemory} title={t('processes.privateBytes')}>
            {formatBytes(process.privateBytes)}
          </DataBar>
        ),
      },
      {
        id: 'io',
        title: t('processes.io'),
        width: 108,
        minWidth: 800,
        align: 'right',
        sortValue: (process) =>
          process.ioReadBytesPerSecond === null && process.ioWriteBytesPerSecond === null
            ? null
            : (process.ioReadBytesPerSecond ?? 0) + (process.ioWriteBytesPerSecond ?? 0),
        render: (process) => (
          <span className="tnum">
            {process.ioReadBytesPerSecond === null
              ? '—'
              : formatRate((process.ioReadBytesPerSecond ?? 0) + (process.ioWriteBytesPerSecond ?? 0))}
          </span>
        ),
      },
    ],
    [t, cores, maxMemory],
  )

  // ---- actions -------------------------------------------------------------

  async function end(process: Process, tree: boolean) {
    const confirmed = await confirm({
      title: tree ? t('processes.endTree') : t('processes.end'),
      body: t(tree ? 'processes.confirmEndTree' : 'processes.confirmEnd', { name: process.name, pid: process.pid }),
      confirmLabel: t('processes.end'),
      danger: true,
    })

    if (!confirmed) return

    const ok = await reportAction(
      () => api.processTerminate(process.pid, tree),
      t('processes.ended', { name: process.name }),
      toast,
      t,
    )

    if (ok) polling.refresh()
  }

  async function suspend(process: Process) {
    const confirmed = await confirm({
      title: t('processes.suspend'),
      body: t('processes.confirmSuspend', { name: process.name }),
      danger: true,
      confirmLabel: t('processes.suspend'),
    })

    if (!confirmed) return

    const ok = await reportAction(
      () => api.processSuspend(process.pid),
      t('processes.suspended', { name: process.name }),
      toast,
      t,
    )

    if (ok) polling.refresh()
  }

  async function resume(process: Process) {
    const ok = await reportAction(
      () => api.processResume(process.pid),
      t('processes.resumed', { name: process.name }),
      toast,
      t,
    )

    if (ok) polling.refresh()
  }

  async function setPriority(process: Process, priority: number) {
    await reportAction(
      () => api.processSetPriority(process.pid, priority),
      t('processes.prioritySet', { name: process.name, priority: priorityLabel(priority, t) }),
      toast,
      t,
    )
  }

  async function copyCommand(process: Process) {
    try {
      const details = await api.processDetails(process.pid)

      if (details.commandLine && (await copyText(details.commandLine))) toast.success(t('common.copied'))
    } catch (cause) {
      toast.failure(cause)
    }
  }

  const onRowContextMenu = (process: Process, event: MouseEvent) => {
    // The idle, system and registry processes cannot be acted on.
    const critical = process.pid <= 4

    menu.open(event, [
      { label: t('processes.end'), danger: true, disabled: critical, onSelect: () => void end(process, false) },
      { label: t('processes.endTree'), danger: true, disabled: critical, onSelect: () => void end(process, true) },
      {
        label: t('processes.suspend'),
        disabled: critical,
        separator: true,
        onSelect: () => void suspend(process),
      },
      { label: t('processes.resume'), disabled: critical, onSelect: () => void resume(process) },
      { label: t('processes.copyCommand'), separator: true, onSelect: () => void copyCommand(process) },
      ...PRIORITIES.map((value) => ({
        label: priorityLabel(value, t),
        checked: value === process.priority,
        disabled: critical,
        separator: value === PRIORITIES[0],
        onSelect: () => void setPriority(process, value),
      })),
    ])
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 px-3 pt-3 pb-2">
          <SearchBox
            className="w-72 max-w-full"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
            placeholder={t('processes.searchPlaceholder')}
            aria-label={t('common.search')}
          />
          <span className="text-xs text-muted">
            {t('status.processes', { count: rows.length })}
            {rows.length !== processes.length && ` / ${processes.length}`}
          </span>
          {error && <Pill tone="danger">{error}</Pill>}
        </div>

        <div className="min-h-0 flex-1 px-3 pb-1">
          <DataTable
            ariaLabel={t('processes.title')}
            columns={columns}
            rows={rows}
            rowKey={(process) => process.pid}
            initialSort={{ key: 'cpu', direction: 'desc' }}
            selectedKey={selectedPid}
            scrollToKey={selectedPid}
            onRowClick={(process) => setSelectedPid(process.pid)}
            onRowContextMenu={onRowContextMenu}
            emptyState={<EmptyState>{t('common.empty')}</EmptyState>}
          />
        </div>
      </div>

      <ProcessDetails
        process={selected}
        onClose={() => setSelectedPid(null)}
        onEnd={(tree) => selected && void end(selected, tree)}
        onSuspend={() => selected && void suspend(selected)}
        onResume={() => selected && void resume(selected)}
        onSetPriority={(priority) => selected && void setPriority(selected, priority)}
      />
    </div>
  )
}
