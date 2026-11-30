import { useEffect, useRef, useState, type ReactNode } from 'react'

import { useT } from '../i18n'

export interface ChartSeries {
  name: string
  /** A CSS color, e.g. "var(--chart-cpu)". */
  color: string
  values: (number | null)[]
}

interface Props {
  series: ChartSeries[]
  /** Upper bound of the y axis; defaults to a "nice" value above the largest sample. */
  max?: number
  /** How the default maximum is rounded; `niceCeiling` unless the values are bytes. */
  niceMax?: (largest: number) => number
  /** Stable across renders (module level or memoized), like `series` itself. */
  format: (value: number) => string
  height?: number
  /** Labels under the x axis: start, middle, end. */
  axisLabels: [string, string, string]
  /** Fills the area between the first line and the baseline. */
  filled?: boolean
  /**
   * Number of samples that span the full width. Until that many exist the
   * lines grow from the right edge ("now"), so the time axis stays truthful.
   */
  timeWindow?: number
}

const PADDING = { top: 10, right: 12, bottom: 20, left: 58 }
const DURATION_MS = 450
const FONT = '12px "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", sans-serif'

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Resolves "var(--name)" to the color it has under the current theme. */
function cssColor(color: string): string {
  if (!color.startsWith('var(')) return color

  return getComputedStyle(document.documentElement).getPropertyValue(color.slice(4, -1)).trim() || color
}

/**
 * A line through the points that never overshoots them (monotone cubic
 * interpolation). Gaps between null samples break the line.
 */
function linePath(points: { x: number; y: number }[], present: boolean[]): Path2D {
  const path = new Path2D()
  let open = false

  for (let i = 0; i < points.length - 1; i++) {
    const current = points[i]
    const next = points[i + 1]

    if (!present[i] || !present[i + 1]) {
      open = false
      continue
    }

    if (!open) {
      path.moveTo(current.x, current.y)
      open = true
    }

    const previous = points[i - 1] ?? current
    const after = points[i + 2] ?? next
    const step = next.x - current.x
    // Tangents by finite difference, flattened at local extremes to stay monotone.
    const risingCurrent = (next.y - current.y) * (previous.y - current.y) <= 0
    const risingNext = (current.y - after.y) * (current.y - next.y) <= 0
    const tangentCurrent = risingCurrent ? 0 : ((next.y - previous.y) / (next.x - previous.x || 1)) * step
    const tangentNext = risingNext ? 0 : ((after.y - current.y) / (after.x - current.x || 1)) * step

    path.bezierCurveTo(
      current.x + step / 3,
      current.y + tangentCurrent / 3,
      next.x - step / 3,
      next.y - tangentNext / 3,
      next.x,
      next.y,
    )
  }

  return path
}

/** Rounds a maximum up to a clean number so the y axis gets readable labels. */
export function niceCeiling(value: number): number {
  if (value <= 0) return 1

  const magnitude = Math.pow(10, Math.floor(Math.log10(value)))
  const normalized = value / magnitude

  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    if (normalized <= step) return step * magnitude
  }

  return 10 * magnitude
}

const sameShape = (left: (number | null)[][], right: (number | null)[][]) =>
  left.length === right.length && left.every((row, index) => row.length === right[index].length)

/**
 * A canvas chart of one or more series over time. New samples ease in, so the
 * lines glide instead of jumping once per refresh.
 */
export function AreaChart({ series, max, niceMax = niceCeiling, format, height = 150, axisLabels, filled = false, timeWindow }: Props) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height })
  const [hoverX, setHoverX] = useState<number | null>(null)
  // The values currently on screen; an interrupted animation resumes from here.
  const displayed = useRef<(number | null)[][] | null>(null)

  const length = Math.max(0, ...series.map((item) => item.values.length))
  const upper = max ?? niceMax(Math.max(0, ...series.flatMap((item) => item.values.map((v) => v ?? 0))))
  const [labelStart, labelMiddle, labelEnd] = axisLabels

  // The x axis always spans `windowSize` samples; with fewer, the newest sample
  // sits at the right edge and the empty past stays empty.
  const windowSize = Math.max(timeWindow ?? 1, length)
  const offset = windowSize - length
  const sampleX = (at: number) => (at + offset) / Math.max(1, windowSize - 1)

  // The sample under the pointer, or null over the not yet sampled past.
  const hoverSample = hoverX === null || length < 2 ? null : Math.round(hoverX * (windowSize - 1)) - offset
  const hoverIndex = hoverSample !== null && hoverSample >= 0 && hoverSample < length ? hoverSample : null

  useEffect(() => {
    const element = canvasRef.current?.parentElement
    if (!element) return

    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: Math.floor(entry.contentRect.width), height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [height])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || size.width === 0) return

    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(size.width * ratio)
    canvas.height = Math.round(size.height * ratio)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)

    const plotWidth = size.width - PADDING.left - PADDING.right
    const plotHeight = size.height - PADDING.top - PADDING.bottom
    const lineColor = cssColor('var(--line-strong)')
    const textColor = cssColor('var(--muted)')
    const colors = series.map((item) => cssColor(item.color))

    // `hover` is the hovered sample index, or null when the pointer is over
    // the part of the axis that has no samples yet (or outside the plot).
    const draw = (values: (number | null)[][], hover: number | null) => {
      context.clearRect(0, 0, size.width, size.height)
      context.font = FONT

      // Grid lines and y labels.
      for (let tick = 0; tick <= 4; tick++) {
        const y = PADDING.top + (plotHeight * tick) / 4
        context.strokeStyle = lineColor
        context.lineWidth = 1
        context.setLineDash(tick === 4 ? [] : [3, 4])
        context.beginPath()
        context.moveTo(PADDING.left, y + 0.5)
        context.lineTo(PADDING.left + plotWidth, y + 0.5)
        context.stroke()
        context.setLineDash([])
        context.fillStyle = textColor
        context.textAlign = 'right'
        context.textBaseline = 'middle'
        context.fillText(format(upper * (1 - tick / 4)), PADDING.left - 8, y)
      }

      context.textBaseline = 'alphabetic'
      context.fillStyle = textColor
      context.textAlign = 'left'
      context.fillText(labelStart, PADDING.left, size.height - 5)
      context.textAlign = 'center'
      context.fillText(labelMiddle, PADDING.left + plotWidth / 2, size.height - 5)
      context.textAlign = 'right'
      context.fillText(labelEnd, PADDING.left + plotWidth, size.height - 5)

      values.forEach((row, index) => {
        const points = row.map((value, at) => ({
          x: PADDING.left + plotWidth * sampleX(at),
          // Clamped: while a new sample eases in, an outgoing one may still be above the new maximum.
          y: Math.max(PADDING.top, Math.min(PADDING.top + plotHeight, PADDING.top + plotHeight * (1 - (value ?? 0) / upper))),
        }))
        const present = row.map((value) => value !== null)
        const path = linePath(points, present)
        const first = present.indexOf(true)
        const last = present.lastIndexOf(true)

        if (filled && first >= 0) {
          const area = new Path2D(path)
          area.lineTo(points[last].x, PADDING.top + plotHeight)
          area.lineTo(points[first].x, PADDING.top + plotHeight)
          area.closePath()
          const gradient = context.createLinearGradient(0, PADDING.top, 0, PADDING.top + plotHeight)
          gradient.addColorStop(0, colors[index])
          gradient.addColorStop(1, colors[index])
          context.save()
          context.globalAlpha = 0.1
          context.fillStyle = gradient
          context.fill(area)
          context.restore()
        }

        context.strokeStyle = colors[index]
        context.lineWidth = 2
        context.lineJoin = 'round'
        context.lineCap = 'round'
        context.stroke(path)
      })

      // Crosshair with a dot on every series at the hovered sample.
      if (hover === null || length < 2) return

      const x = PADDING.left + plotWidth * sampleX(hover)
      context.strokeStyle = lineColor
      context.lineWidth = 1
      context.beginPath()
      context.moveTo(x, PADDING.top)
      context.lineTo(x, PADDING.top + plotHeight)
      context.stroke()

      values.forEach((row, index) => {
        const value = row[hover]
        if (value === null || value === undefined) return

        context.fillStyle = colors[index]
        context.beginPath()
        context.arc(x, PADDING.top + plotHeight * (1 - value / upper), 3.5, 0, Math.PI * 2)
        context.fill()
      })
    }

    const target = series.map((item) => item.values)
    const from = displayed.current
    const animate = from && sameShape(from, target) && !reduceMotion()

    if (!animate) {
      draw(target, hoverIndex)
      displayed.current = target
      return
    }

    const start = performance.now()
    let frame = 0

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / DURATION_MS)
      const eased = 1 - Math.pow(1 - progress, 3)
      const current = target.map((row, index) =>
        row.map((value, at) => {
          const before = from[index][at]
          return typeof value === 'number' && typeof before === 'number'
            ? before + (value - before) * eased
            : value
        }),
      )

      displayed.current = current
      draw(current, hoverIndex)

      if (progress < 1) frame = requestAnimationFrame(step)
    }

    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [series, upper, size, filled, format, niceMax, hoverIndex, length, windowSize, offset, labelStart, labelMiddle, labelEnd])

  const plotWidth = size.width - PADDING.left - PADDING.right

  return (
    <div
      className="relative w-full"
      style={{ height }}
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const x = (event.clientX - rect.left - PADDING.left) / plotWidth
        setHoverX(x < 0 || x > 1 ? null : x)
      }}
      onMouseLeave={() => setHoverX(null)}
    >
      <canvas ref={canvasRef} className="block size-full" />
      {hoverIndex !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs shadow-card"
          style={{ left: PADDING.left + plotWidth * sampleX(hoverIndex), top: 0 }}
        >
          {series.map((item) => {
            const value = item.values[hoverIndex]

            return (
              <div key={item.name} className="flex items-center gap-2 whitespace-nowrap">
                <span className="size-2 rounded-full" style={{ background: item.color }} />
                <span className="text-muted">{item.name}</span>
                <span className="tnum font-medium text-text">
                  {value === null || value === undefined ? t('overview.noData') : format(value)}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function Legend({ items }: { items: { name: string; color: string; value: ReactNode }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      {items.map((item) => (
        <div key={item.name} className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: item.color }} />
          <span className="text-muted">{item.name}</span>
          <span className="tnum font-medium text-text">{item.value}</span>
        </div>
      ))}
    </div>
  )
}
