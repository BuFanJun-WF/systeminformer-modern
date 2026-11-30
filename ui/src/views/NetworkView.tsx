import { useEffect, useMemo, useState } from 'react'
import { Network, PlugZap, X } from 'lucide-react'

import type { Column } from '../components/DataTable'
import { DataTable } from '../components/DataTable'
import { useConfirm } from '../components/Dialog'
import { Chip, EmptyState, IconButton, Pill } from '../components/primitives'
import { useToast } from '../components/Toast'
import { reportAction } from '../actions'
import { api } from '../api'
import { formatAddress, formatInteger } from '../format'
import { useDebouncedValue, usePolling } from '../hooks'
import { LOCALE, useT } from '../i18n'
import { useSettings } from '../settings'
import { TCP_STATE_LISTEN, type Connection } from '../types'
import { tcpStateLabel, tcpStateTone } from './labels'

type Filter = 'all' | 'tcp' | 'udp' | 'listening'

/** Connections change less often than process counters. */
const NETWORK_INTERVAL_MS = 2000

// The owning process is part of the key: one UDP endpoint is often bound by
// many processes at once (mDNS 5353), and those are different rows.
const connectionKey = (connection: Connection) =>
  `${connection.protocol}|${connection.family}|${connection.localAddress}:${connection.localPort}|${connection.remoteAddress ?? ''}:${connection.remotePort}|${connection.processId}`

export function NetworkView() {
  const t = useT()
  const toast = useToast()
  const confirm = useConfirm()
  const settings = useSettings()
  const locale = LOCALE[settings.language]
  const polling = usePolling(api.networkSnapshot, Math.max(settings.interval, NETWORK_INTERVAL_MS))
  const connections = useMemo(() => polling.data?.connections ?? [], [polling.data])

  const processNames = usePolling(async () => {
    const snapshot = await api.processSnapshot()

    return new Map(snapshot.processes.map((process) => [process.pid, process.name]))
  }, 10000)

  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const text = useDebouncedValue(query.trim().toLowerCase(), 120)

  const rows = useMemo(
    () =>
      connections.filter((connection) => {
        if (filter === 'tcp' && connection.protocol !== 'tcp') return false
        if (filter === 'udp' && connection.protocol !== 'udp') return false
        if (filter === 'listening' && connection.state !== TCP_STATE_LISTEN) return false

        if (!text) return true

        const processName = processNames.data?.get(connection.processId) ?? ''

        return (
          connection.localAddress.includes(text) ||
          connection.remoteAddress?.includes(text) ||
          String(connection.localPort) === text ||
          String(connection.remotePort) === text ||
          String(connection.processId) === text ||
          processName.toLowerCase().includes(text)
        )
      }),
    [connections, filter, text, processNames.data],
  )

  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const selected = useMemo(
    () => connections.find((connection) => connectionKey(connection) === selectedKey) ?? null,
    [connections, selectedKey],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedKey(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const processName = (pid: number) => processNames.data?.get(pid)

  const columns = useMemo<Column<Connection>[]>(
    () => [
      {
        id: 'protocol',
        title: t('network.protocol'),
        width: 104,
        sortValue: (connection) => connection.protocol,
        render: (connection) => (
          <span className="flex items-center gap-1.5">
            <span className="tnum font-medium text-text">{connection.protocol.toUpperCase()}</span>
            {connection.family === 6 && <span className="text-xs text-muted">v6</span>}
          </span>
        ),
      },
      {
        id: 'local',
        title: t('network.local'),
        sortValue: (connection) => formatAddress(connection.localAddress, connection.localPort),
        render: (connection) => (
          <span className="font-mono text-xs" title={connection.localAddress}>
            {formatAddress(connection.localAddress, connection.localPort)}
          </span>
        ),
      },
      {
        id: 'remote',
        title: t('network.remote'),
        sortValue: (connection) =>
          connection.remoteAddress ? formatAddress(connection.remoteAddress, connection.remotePort) : null,
        render: (connection) =>
          connection.remoteAddress ? (
            <span className="font-mono text-xs" title={connection.remoteAddress}>
              {formatAddress(connection.remoteAddress, connection.remotePort)}
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: 'state',
        title: t('network.state'),
        width: 124,
        minWidth: 660,
        sortValue: (connection) => connection.state,
        render: (connection) =>
          connection.protocol === 'udp' ? (
            <span className="text-muted">—</span>
          ) : (
            <Pill tone={tcpStateTone(connection.state, connection.protocol)}>{tcpStateLabel(connection.state, t)}</Pill>
          ),
      },
      {
        id: 'process',
        title: t('network.process'),
        sortValue: (connection) => processName(connection.processId) ?? '',
        render: (connection) => (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-text">{processName(connection.processId) ?? '—'}</span>
            <span className="tnum shrink-0 text-xs text-muted">{connection.processId}</span>
          </span>
        ),
      },
    ],
    [t, processNames.data],
  )

  async function closeConnection(connection: Connection) {
    const confirmed = await confirm({
      title: t('network.close'),
      body: t('network.confirmClose'),
      confirmLabel: t('network.close'),
      danger: true,
    })

    if (!confirmed) return

    if (connection.protocol !== 'tcp') {
      toast.info(t('network.closeUnsupported'))
      return
    }

    const ok = await reportAction(
      () =>
        api.networkClose({
          protocol: connection.protocol,
          localAddress: connection.localAddress,
          localPort: connection.localPort,
          remoteAddress: connection.remoteAddress ?? '',
          remotePort: connection.remotePort,
        }),
      t('network.closed'),
      toast,
      t,
    )

    if (ok) polling.refresh()
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3 pb-2">
          <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
            {t('common.all')}
          </Chip>
          <Chip active={filter === 'tcp'} onClick={() => setFilter('tcp')}>
            {t('network.tcp')}
          </Chip>
          <Chip active={filter === 'udp'} onClick={() => setFilter('udp')}>
            {t('network.udp')}
          </Chip>
          <Chip active={filter === 'listening'} onClick={() => setFilter('listening')}>
            {t('network.listening')}
          </Chip>
          <input
            type="text"
            spellCheck={false}
            data-search-input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('network.searchPlaceholder')}
            aria-label={t('common.search')}
            className="h-7 w-56 rounded-full border border-line bg-surface-2 px-3 text-xs text-text outline-none placeholder:text-muted focus:border-accent/60"
          />
          <span className="ml-auto text-xs text-muted">
            {t('network.connections', { count: formatInteger(rows.length, locale) })}
          </span>
        </div>

        <div className="min-h-0 flex-1 px-3 pb-1">
          <DataTable
            ariaLabel={t('network.title')}
            columns={columns}
            rows={rows}
            rowKey={connectionKey}
            initialSort={{ key: 'protocol', direction: 'asc' }}
            rowHeight={28}
            selectedKey={selectedKey}
            scrollToKey={selectedKey}
            onRowClick={(connection) => setSelectedKey(connectionKey(connection))}
            emptyState={<EmptyState>{t('common.empty')}</EmptyState>}
          />
        </div>
      </div>

      <aside className="flex w-[340px] shrink-0 flex-col border-l border-line bg-surface/70">
        {selected ? (
          <NetworkPanel
            connection={selected}
            processName={processName(selected.processId)}
            onClose={() => setSelectedKey(null)}
            onCloseConnection={() => void closeConnection(selected)}
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <EmptyState icon={<Network className="size-7 opacity-50" />}>{t('network.selectHint')}</EmptyState>
          </div>
        )}
      </aside>
    </div>
  )
}

function NetworkPanel({
  connection,
  processName,
  onClose,
  onCloseConnection,
}: {
  connection: Connection
  processName: string | undefined
  onClose: () => void
  onCloseConnection: () => void
}) {
  const t = useT()
  const rows: [string, string][] = [
    [t('network.protocol'), `${connection.protocol.toUpperCase()} · IPv${connection.family}`],
    [t('network.local'), formatAddress(connection.localAddress, connection.localPort)],
    [
      t('network.remote'),
      connection.remoteAddress ? formatAddress(connection.remoteAddress, connection.remotePort) : '—',
    ],
    [
      t('network.state'),
      connection.protocol === 'udp' ? '—' : tcpStateLabel(connection.state, t),
    ],
    [t('network.process'), `${processName ?? '—'} (${connection.processId})`],
  ]

  return (
    <>
      <header className="flex items-start gap-3 px-4 pt-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
          <Network className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-mono text-sm font-semibold text-text">{connection.protocol.toUpperCase()}</h2>
          <p className="truncate text-xs text-muted">
            {processName ?? '—'} · {connection.processId}
          </p>
        </div>
        <IconButton title={t('common.close')} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>

      <div className="mt-3 border-b border-line px-4 pb-3">
        <button
          type="button"
          disabled={connection.protocol !== 'tcp'}
          onClick={onCloseConnection}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg bg-danger px-2.5 text-xs font-medium text-white transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <PlugZap className="size-3.5" />
          {t('network.close')}
        </button>
      </div>

      <dl className="space-y-1 px-4 py-3">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[38%_minmax(0,1fr)] gap-3 border-b border-line py-1.5 last:border-0">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-all font-mono text-xs leading-5 text-text">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}
