import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Activity, Clock, Cpu, Layers, MemoryStick } from 'lucide-react'

import type { EngineInfo, Process } from '../types'
import { api } from '../api'
import { cpuShare, formatBytes, formatDuration, formatInteger, formatPercent, formatRate, niceBytes } from '../format'
import { useHistory, usePolling } from '../hooks'
import { LOCALE, useT } from '../i18n'
import { useSettings } from '../settings'
import { AreaChart, Legend } from '../components/AreaChart'
import { Avatar, Card, usageTone } from '../components/primitives'
import { RingGauge } from '../components/RingGauge'

/** One minute of history at the default one-second refresh. */
const HISTORY = 60

// Stable formatters for the charts, which re-animate when their props change.
const percent = (value: number | null) => formatPercent(value, 0)
const bytes = (value: number) => formatBytes(value)
const rate = (value: number) => formatRate(value)

export function OverviewView({ onOpenProcess }: { onOpenProcess: (pid: number) => void }) {
  const t = useT()
  const settings = useSettings()
  const locale = LOCALE[settings.language]
  const summaryPolling = usePolling(api.systemSummary, settings.interval)
  const processPolling = usePolling(api.processSnapshot, settings.interval)
  const [info, setInfo] = useState<EngineInfo | null>(null)
  const summary = summaryPolling.data
  const snapshot = processPolling.data

  useEffect(() => {
    api.info().then(setInfo).catch(() => undefined)
  }, [])

  const cores = settings.cores ?? 1
  const cpuUsage = useHistory(summary, (sample) => sample.cpu.usage, HISTORY)
  const cpuKernel = useHistory(summary, (sample) => sample.cpu.kernel, HISTORY)
  const cpuUser = useHistory(summary, (sample) => sample.cpu.user, HISTORY)
  const memoryUsed = useHistory(
    summary,
    (sample) => (sample.memory.total > 0 ? 1 - sample.memory.available / sample.memory.total : null),
    HISTORY,
  )
  const diskRead = useHistory(summary, (sample) => sample.io.readBytesPerSecond, HISTORY)
  const diskWrite = useHistory(summary, (sample) => sample.io.writeBytesPerSecond, HISTORY)

  const axisLabels = useMemo<[string, string, string]>(
    () => [t('overview.secondsAgo', { seconds: HISTORY }), t('overview.secondsAgo', { seconds: HISTORY / 2 }), t('overview.now')],
    [t],
  )
  const cpuSeries = useMemo(
    () => [
      { name: t('overview.cpu'), color: 'var(--chart-cpu)', values: cpuUsage },
      { name: t('overview.kernel'), color: 'var(--chart-write)', values: cpuKernel },
      { name: t('overview.user'), color: 'var(--chart-read)', values: cpuUser },
    ],
    [cpuUsage, cpuKernel, cpuUser, t],
  )
  const memorySeries = useMemo(() => [{ name: t('overview.memory'), color: 'var(--chart-memory)', values: memoryUsed }], [memoryUsed, t])
  const diskSeries = useMemo(
    () => [
      { name: t('overview.read'), color: 'var(--chart-read)', values: diskRead },
      { name: t('overview.write'), color: 'var(--chart-write)', values: diskWrite },
    ],
    [diskRead, diskWrite, t],
  )

  const processes = useMemo(() => (snapshot?.processes ?? []).filter((process) => process.pid !== 0), [snapshot])
  const topCpu = useMemo(
    () => [...processes].sort((left, right) => (right.cpu ?? 0) - (left.cpu ?? 0)).slice(0, 6),
    [processes],
  )
  const topMemory = useMemo(
    () => [...processes].sort((left, right) => right.privateBytes - left.privateBytes).slice(0, 6),
    [processes],
  )

  const memory = summary?.memory
  const usedBytes = memory ? Math.max(0, memory.total - memory.available) : null
  const usedFraction = memory && memory.total > 0 ? (usedBytes ?? 0) / memory.total : null

  return (
    <div className="h-full space-y-4 overflow-y-auto p-4">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <MetricCard icon={<Cpu className="size-4" />} title={t('overview.cpu')} subtitle={info?.cpu.name ?? undefined}>
          <div className="flex items-center gap-4">
            <RingGauge fraction={summary?.cpu.usage ?? 0} colors={['var(--chart-cpu)', 'var(--chart-memory)']}>
              <span className="tnum text-lg font-semibold text-text">{percent(summary?.cpu.usage ?? 0)}</span>
            </RingGauge>
            <div className="min-w-0 flex-1 space-y-2 text-xs">
              <SplitRow label={t('overview.kernel')} fraction={summary?.cpu.kernel ?? 0} />
              <SplitRow label={t('overview.user')} fraction={summary?.cpu.user ?? 0} />
              <p className="text-muted">{t('overview.cores', { count: summary?.cpu.cores.length ?? cores })}</p>
            </div>
          </div>
        </MetricCard>

        <MetricCard icon={<MemoryStick className="size-4" />} title={t('overview.memory')}>
          <div className="flex items-center gap-4">
            <RingGauge
              fraction={usedFraction ?? 0}
              colors={['var(--chart-memory)', 'var(--chart-cpu)']}
            >
              <span className="tnum text-lg font-semibold text-text">
                {usedFraction === null ? '—' : percent(usedFraction)}
              </span>
            </RingGauge>
            <dl className="min-w-0 flex-1 space-y-1 text-xs">
              <Stat label={t('overview.used')} value={formatBytes(usedBytes)} />
              <Stat label={t('overview.available')} value={formatBytes(memory?.available)} />
              <Stat label={t('overview.cached')} value={formatBytes(memory?.cached)} />
            </dl>
          </div>
        </MetricCard>

        <MetricCard icon={<Clock className="size-4" />} title={t('overview.uptime')}>
          <p className="tnum text-2xl font-semibold text-text">{formatDuration(summary?.uptimeSeconds)}</p>
          <dl className="mt-3 space-y-1 text-xs">
            <Stat label={t('overview.committed')} value={memory ? `${formatBytes(memory.committed)} / ${formatBytes(memory.commitLimit)}` : null} />
            <Stat
              label={`${t('overview.pagedPool')} / ${t('overview.nonPagedPool')}`}
              value={memory ? `${formatBytes(memory.pagedPool)} / ${formatBytes(memory.nonPagedPool)}` : null}
            />
          </dl>
        </MetricCard>

        <MetricCard icon={<Layers className="size-4" />} title={t('overview.processes')}>
          <p className="tnum text-2xl font-semibold text-text">{formatInteger(processes.length, locale)}</p>
          <dl className="mt-3 space-y-1 text-xs">
            <Stat label={t('overview.threads')} value={formatInteger(summary?.threads, locale)} />
            <Stat label={t('overview.handles')} value={formatInteger(summary?.handles, locale)} />
          </dl>
        </MetricCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <ChartHeader title={t('overview.cpuHistory')} subtitle={t('overview.secondsAgo', { seconds: HISTORY })}>
            <Legend
              items={[
                { name: t('overview.cpu'), color: 'var(--chart-cpu)', value: percent(summary?.cpu.usage ?? 0) },
                { name: t('overview.kernel'), color: 'var(--chart-write)', value: percent(summary?.cpu.kernel ?? 0) },
                { name: t('overview.user'), color: 'var(--chart-read)', value: percent(summary?.cpu.user ?? 0) },
              ]}
            />
          </ChartHeader>
          <div className="px-2 pb-2">
            <AreaChart series={cpuSeries} max={1} format={percent} height={170} axisLabels={axisLabels} filled timeWindow={HISTORY} />
          </div>
        </Card>

        <Card>
          <ChartHeader title={t('overview.memoryHistory')} subtitle={`${formatBytes(usedBytes)} / ${formatBytes(memory?.total)}`}>
            <Legend items={[{ name: t('overview.memory'), color: 'var(--chart-memory)', value: percent(usedFraction ?? 0) }]} />
          </ChartHeader>
          <div className="px-2 pb-2">
            <AreaChart series={memorySeries} max={1} format={percent} height={170} axisLabels={axisLabels} filled timeWindow={HISTORY} />
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <ChartHeader title={t('overview.diskHistory')}>
            <Legend
              items={[
                { name: t('overview.read'), color: 'var(--chart-read)', value: rate(summary?.io.readBytesPerSecond ?? 0) },
                { name: t('overview.write'), color: 'var(--chart-write)', value: rate(summary?.io.writeBytesPerSecond ?? 0) },
              ]}
            />
          </ChartHeader>
          <div className="px-2 pb-2">
            <AreaChart series={diskSeries} format={bytes} niceMax={niceBytes} height={140} axisLabels={axisLabels} timeWindow={HISTORY} />
          </div>
        </Card>

        <Card>
          <header className="flex items-center gap-2 px-4 pt-3 pb-2 text-sm font-semibold text-text">
            <Activity className="size-4 text-accent-text" />
            {t('processes.title')}
          </header>
          <TopLists topCpu={topCpu} topMemory={topMemory} cores={cores} onOpen={onOpenProcess} />
        </Card>
      </div>

      <Card title={t('overview.cores', { count: summary?.cpu.cores.length ?? cores })}>
        <CoreGrid usages={summary?.cpu.cores.map((core) => core.usage ?? 0) ?? []} />
      </Card>
    </div>
  )
}

function MetricCard({ icon, title, subtitle, children }: { icon: ReactNode; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <Card>
      <header className="flex items-center gap-2 px-4 pt-3 text-text">
        <span className="text-accent-text">{icon}</span>
        <h2 className="text-sm font-semibold">{title}</h2>
        {subtitle && <span className="min-w-0 flex-1 truncate text-right text-xs text-muted">{subtitle}</span>}
      </header>
      <div className="px-4 pt-2 pb-4">{children}</div>
    </Card>
  )
}

function ChartHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-1">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-text">{title}</h2>
        {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
      </div>
      {children}
    </header>
  )
}

function SplitRow({ label, fraction }: { label: string; fraction: number }) {
  return (
    <div className="grid grid-cols-[56px_minmax(0,1fr)_40px] items-center gap-2">
      <span className="truncate text-muted">{label}</span>
      <div className="h-1.5 overflow-hidden rounded-full bg-hover">
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.min(1, fraction) * 100}%` }} />
      </div>
      <span className="tnum text-right text-text">{percent(fraction)}</span>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="truncate text-muted">{label}</dt>
      <dd className="tnum shrink-0 text-text">{value ?? '—'}</dd>
    </div>
  )
}

/** One bar per logical processor. */
function CoreGrid({ usages }: { usages: number[] }) {
  const t = useT()

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 px-4 pb-4">
      {usages.map((usage, index) => (
        <div key={index} className="rounded-lg bg-surface-2 p-2">
          <div className="flex items-baseline justify-between text-xs">
            <span className="whitespace-nowrap text-muted">CPU {index}</span>
            <span className="tnum text-text">{percent(usage)}</span>
          </div>
          <div className="mt-1.5 flex h-14 items-end overflow-hidden rounded-md bg-hover">
            <div
              className={`w-full rounded-md transition-[height] duration-500 ease-out ${usageTone(usage)}`}
              style={{ height: `${Math.min(1, usage) * 100}%` }}
            />
          </div>
        </div>
      ))}
      {usages.length === 0 && <p className="col-span-full py-4 text-center text-sm text-muted">{t('overview.noData')}</p>}
    </div>
  )
}

function TopLists({ topCpu, topMemory, cores, onOpen }: { topCpu: Process[]; topMemory: Process[]; cores: number; onOpen: (pid: number) => void }) {
  const t = useT()
  const maxCpu = Math.max(1e-9, ...topCpu.map((process) => cpuShare(process.cpu, cores) ?? 0))
  const maxMemory = Math.max(1, ...topMemory.map((process) => process.privateBytes))

  return (
    <div className="grid grid-cols-2 gap-3 px-3 pb-3">
      <TopList title={t('overview.topCpu')} processes={topCpu} fraction={(process) => (cpuShare(process.cpu, cores) ?? 0) / maxCpu} value={(process) => percent(cpuShare(process.cpu, cores))} onOpen={onOpen} />
      <TopList title={t('overview.topMemory')} processes={topMemory} fraction={(process) => process.privateBytes / maxMemory} value={(process) => formatBytes(process.privateBytes)} onOpen={onOpen} />
    </div>
  )
}

function TopList({
  title,
  processes,
  fraction,
  value,
  onOpen,
}: {
  title: string
  processes: Process[]
  fraction: (process: Process) => number
  value: (process: Process) => string
  onOpen: (pid: number) => void
}) {
  return (
    <div className="min-w-0">
      <h3 className="px-1 pb-1 text-xs font-semibold text-muted">{title}</h3>
      <ul>
        {processes.map((process) => (
          <li key={process.pid}>
            <button
              type="button"
              onClick={() => onOpen(process.pid)}
              title={process.name}
              className="relative grid h-7 w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-1 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Avatar name={process.name} size={16} />
                <span className="truncate text-text">{process.name}</span>
              </span>
              <span className="tnum text-xs text-text-2">{value(process)}</span>
              <span className="absolute inset-x-1 bottom-0 h-0.5 overflow-hidden rounded-full">
                <span className="block h-full rounded-full bg-accent/60" style={{ width: `${Math.min(1, fraction(process)) * 100}%` }} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
