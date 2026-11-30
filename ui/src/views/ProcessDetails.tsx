import type { ReactNode } from 'react'
import { ChevronDown, MousePointerClick, Pause, Play, Square, X } from 'lucide-react'

import type { Process, ProcessDetails as ProcessDetailsData, ProcessModule, ProcessThread } from '../types'
import { PRIORITIES } from '../types'
import { api } from '../api'
import { useNow, usePolling } from '../hooks'
import { LOCALE, useT } from '../i18n'
import { useSettings } from '../settings'
import { formatBytes, formatDuration, formatInteger, formatSeconds } from '../format'
import { Dropdown, type MenuItem } from '../components/Menu'
import { Avatar, Button, EmptyState, Field, IconButton, Pill, SectionTitle } from '../components/primitives'
import { integrityLabel, integrityTone, priorityLabel, threadStateLabel, waitReasonLabel } from './labels'

const MAX_ROWS = 200

/**
 * Polls something about one process. Data about a previously selected process
 * is never shown: every result is tagged with the PID it belongs to.
 */
function useProcessQuery<T>(pid: number | null, fetcher: (pid: number) => Promise<T>, intervalMs: number) {
  const polling = usePolling(
    async () => ({ pid, value: await fetcher(pid as number) }),
    intervalMs,
    pid !== null,
    [pid],
  )

  return polling.data && polling.data.pid === pid ? polling.data.value : null
}

// Column layouts of the thread and module lists. They share the row grid and
// the header, and are sized for the 420px details panel: the fixed columns
// (IDs, numbers) are only as wide as their values, and the names get the rest.
// English labels are the widest; "Deferred ready" (state) and
// "Dispatch interrupt" (wait reason) each fit their column with room to spare,
// as do a 7-digit thread ID and the "Priority" / "CPU time" headers.
const THREAD_COLUMNS = '48px minmax(0,1fr) minmax(0,1.25fr) 42px 58px'
const MODULE_COLUMNS = 'minmax(0,1fr) 72px 108px'
const LIST_GRID = 'grid gap-1.5 px-2'

function HeaderRow({ cells, template }: { cells: ReactNode[]; template: string }) {
  return (
    <div className={`${LIST_GRID} border-b border-line bg-surface-2 py-1.5 text-muted`} style={{ gridTemplateColumns: template }}>
      {cells.map((cell, index) => (
        <span key={index} className="truncate">
          {cell}
        </span>
      ))}
    </div>
  )
}

function Flags({ process }: { process: ProcessDetailsData | Process }) {
  const t = useT()

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {process.elevated === true && <Pill tone="warn">{t('processes.elevated')}</Pill>}
      {process.protected === true && <Pill tone="danger">{t('processes.protected')}</Pill>}
      {process.appContainer === true && <Pill tone="info">{t('processes.appContainer')}</Pill>}
      {process.wow64 === true && <Pill tone="muted">{t('processes.wow64')}</Pill>}
      {process.integrity !== null && process.integrity !== undefined && (
        <Pill tone={integrityTone(process.integrity)} title={t('processes.integrity')}>
          {integrityLabel(process.integrity, t)}
        </Pill>
      )}
    </div>
  )
}

interface Props {
  process: Process | null
  onClose: () => void
  onEnd: (tree: boolean) => void
  onSuspend: () => void
  onResume: () => void
  onSetPriority: (priority: number) => void
}

/** Side panel with everything known about the selected process. */
export function ProcessDetails({ process, onClose, onEnd, onSuspend, onResume, onSetPriority }: Props) {
  const t = useT()
  const language = useSettings().language
  const now = useNow(1000)
  const pid = process?.pid ?? null
  const details = useProcessQuery<ProcessDetailsData>(pid, api.processDetails, 5000)
  const threads = useProcessQuery<ProcessThread[]>(pid, api.processThreads, 5000)
  const modules = useProcessQuery<ProcessModule[]>(pid, api.processModules, 10000)

  if (!process) {
    return (
      <aside className="flex w-[420px] shrink-0 items-center justify-center border-l border-line bg-surface/60">
        <EmptyState icon={<MousePointerClick className="size-7 opacity-50" />}>{t('processes.selectHint')}</EmptyState>
      </aside>
    )
  }

  const critical = process.pid <= 4
  const locale = LOCALE[language]
  const runningSeconds = process.startTime === null ? null : Math.max(0, (now - process.startTime) / 1000)
  const source = details ?? process
  const priorityItems: MenuItem[] = PRIORITIES.map((value) => ({
    label: priorityLabel(value, t),
    checked: value === process.priority,
    disabled: critical,
    onSelect: () => onSetPriority(value),
  }))

  return (
    <aside className="flex w-[420px] shrink-0 flex-col border-l border-line bg-surface/70">
      <header className="flex items-start gap-3 px-4 pt-4">
        <Avatar name={process.name} size={36} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-text" title={process.name}>
            {process.name}
          </h2>
          <div className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted">
            <span className="tnum shrink-0">{t('processes.pid')} {process.pid}</span>
            <span className="truncate">{process.user}</span>
          </div>
        </div>
        <IconButton title={t('common.close')} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-line px-4 pb-3">
        <Dropdown
          trigger={
            <Button variant="danger" icon={<Square className="size-3.5" />} disabled={critical}>
              {t('processes.end')}
              <ChevronDown className="size-3.5" />
            </Button>
          }
          items={[
            { label: t('processes.end'), onSelect: () => onEnd(false) },
            { label: t('processes.endTree'), separator: true, onSelect: () => onEnd(true) },
          ]}
        />
        <Button icon={<Pause className="size-3.5" />} onClick={onSuspend} disabled={critical}>
          {t('processes.suspend')}
        </Button>
        <Button icon={<Play className="size-3.5" />} onClick={onResume} disabled={critical}>
          {t('processes.resume')}
        </Button>
        <Dropdown
          align="end"
          trigger={
            <Button disabled={critical}>
              {t('processes.setPriority')}: {priorityLabel(process.priority, t)}
              <ChevronDown className="size-3.5" />
            </Button>
          }
          items={priorityItems}
        />
      </div>

      <div className="group min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-3">
        <Flags process={source} />

        <section>
          <SectionTitle>{t('processes.general')}</SectionTitle>
          <dl className="mt-1">
            <Field label={t('processes.path')} value={source.path} mono copyable />
            <Field label={t('processes.commandLine')} value={details?.commandLine} mono copyable />
            <Field
              label={t('processes.startTime')}
              value={
                process.startTime === null
                  ? null
                  : `${new Date(process.startTime).toLocaleString(locale, { hour12: false })} · ${t('processes.runningTime')} ${formatDuration(runningSeconds)}`
              }
            />
            <Field label={t('processes.parent')} value={`${t('processes.pid')} ${process.parentId}`} />
            <Field label={t('processes.session')} value={String(process.sessionId)} />
          </dl>
        </section>

        {details?.file && (
          <section>
            <SectionTitle>{t('processes.file')}</SectionTitle>
            <dl className="mt-1">
              <Field label={t('processes.description')} value={details.file.fileDescription} />
              <Field label={t('processes.company')} value={details.file.companyName} />
              <Field label={t('processes.product')} value={details.file.productName} />
              <Field label={t('processes.fileVersion')} value={details.file.fileVersion} />
            </dl>
          </section>
        )}

        <section>
          <SectionTitle>{t('processes.integrity')}</SectionTitle>
          <dl className="mt-1">
            <Field label={t('processes.user')} value={source.user} />
            <Field label={t('processes.sid')} value={details?.sid} mono />
            <Field label={t('processes.elevated')} value={flagsText(source.elevated, t)} />
            <Field label={t('processes.appContainer')} value={flagsText(source.appContainer, t)} />
            <Field label={t('processes.protected')} value={flagsText(source.protected, t)} />
          </dl>
        </section>

        <section>
          <SectionTitle>{t('processes.ioTotals')}</SectionTitle>
          <dl className="mt-1">
            <Field label={t('processes.cpuTime')} value={formatSeconds((details?.kernelSeconds ?? 0) + (details?.userSeconds ?? 0))} />
            <Field label={t('processes.kernelTime')} value={formatSeconds(details?.kernelSeconds)} />
            <Field label={t('processes.userTime')} value={formatSeconds(details?.userSeconds)} />
            <Field label={t('processes.threads')} value={formatInteger(process.threads, locale)} />
            <Field label={t('processes.handles')} value={formatInteger(process.handles, locale)} />
            <Field label={t('processes.privateBytes')} value={formatBytes(process.privateBytes)} />
            <Field label={t('processes.workingSet')} value={formatBytes(process.workingSetBytes)} />
            <Field label={t('processes.peakWorkingSet')} value={formatBytes(process.peakWorkingSetBytes)} />
            <Field label={t('processes.virtualBytes')} value={formatBytes(process.virtualBytes)} />
            <Field label={t('processes.read')} value={formatBytes(details?.readBytes)} />
            <Field label={t('processes.write')} value={formatBytes(details?.writeBytes)} />
            <Field label={t('processes.other')} value={formatBytes(details?.otherBytes)} />
          </dl>
        </section>

        <section>
          <SectionTitle>
            {t('processes.threadsSection')}
            {threads && <span className="ml-1.5 font-normal text-muted">({threads.length})</span>}
          </SectionTitle>
          <div className="mt-2 overflow-hidden rounded-lg border border-line text-xs">
            <HeaderRow
              template={THREAD_COLUMNS}
              cells={[t('processes.tid'), t('processes.state'), t('processes.waitReason'), t('processes.priority'), t('processes.cpuTime')]}
            />
            <div className="max-h-64 overflow-y-auto">
              {(threads ?? []).slice(0, MAX_ROWS).map((thread) => (
                <div
                  key={thread.tid}
                  className={`${LIST_GRID} border-b border-line py-1.5 text-text-2 last:border-0 hover:bg-hover`}
                  style={{ gridTemplateColumns: THREAD_COLUMNS }}
                >
                  <span className="tnum">{thread.tid}</span>
                  <span className="truncate">{threadStateLabel(thread.state, t)}</span>
                  <span className="truncate">{thread.state === 5 ? waitReasonLabel(thread.waitReason, t) : ''}</span>
                  <span className="tnum text-right">{thread.priority}</span>
                  <span className="tnum text-right">{formatSeconds(thread.kernelSeconds + thread.userSeconds)}</span>
                </div>
              ))}
              {threads && threads.length > MAX_ROWS && (
                <div className="px-2 py-1.5 text-muted">… +{threads.length - MAX_ROWS}</div>
              )}
            </div>
          </div>
        </section>

        <section>
          <SectionTitle>
            {t('processes.modulesSection')}
            {modules && <span className="ml-1.5 font-normal text-muted">({modules.length})</span>}
          </SectionTitle>
          <div className="mt-2 overflow-hidden rounded-lg border border-line text-xs">
            <HeaderRow
              template={MODULE_COLUMNS}
              cells={[t('processes.module'), t('processes.size'), t('processes.baseAddress')]}
            />
            <div className="max-h-64 overflow-y-auto">
              {(modules ?? []).slice(0, MAX_ROWS).map((module, index) => (
                <div
                  key={`${module.baseAddress}-${index}`}
                  title={module.fileName ?? undefined}
                  className={`${LIST_GRID} border-b border-line py-1.5 text-text-2 last:border-0 hover:bg-hover`}
                  style={{ gridTemplateColumns: MODULE_COLUMNS }}
                >
                  <span className="truncate text-text">{module.name}</span>
                  <span className="tnum text-right">{formatBytes(module.size)}</span>
                  <span className="truncate text-right font-mono">{module.baseAddress}</span>
                </div>
              ))}
              {modules && modules.length > MAX_ROWS && (
                <div className="px-2 py-1.5 text-muted">… +{modules.length - MAX_ROWS}</div>
              )}
            </div>
          </div>
        </section>
      </div>
    </aside>
  )
}

function flagsText(value: boolean | null | undefined, t: ReturnType<typeof useT>): string {
  if (value === true) return t('common.yes')
  if (value === false) return t('common.no')
  return '—'
}
