/**
 * Focus quality by weekday and hour.
 *
 * A CSS grid rather than a charting library: the data is a small dense matrix,
 * and plain elements give real hover targets and keyboard focus for free.
 *
 * Colour is sequential -- one hue, light to dark -- because the value being
 * encoded is magnitude. A rainbow here would imply categories that do not exist.
 */
import { useState } from 'react'

import type { HeatmapCell, HeatmapResponse } from '@/lib/insightTypes'

// Blue ramp, light to dark. Steps are evenly spaced in lightness.
const RAMP = ['#CCE3FD', '#9DC8F7', '#6AABF1', '#338CED', '#2370CD', '#1757AC']
const EMPTY_CELL = '#F3F4F6'

function hourLabel(hour: number): string {
  const suffix = hour < 12 ? 'am' : 'pm'
  const display = hour % 12 === 0 ? 12 : hour % 12
  return `${display}${suffix}`
}

function rampColor(score: number): string {
  const index = Math.min(RAMP.length - 1, Math.floor((score / 100) * RAMP.length))
  return RAMP[index]
}

export function BestHoursHeatmap({ data }: { data: HeatmapResponse }) {
  const [hovered, setHovered] = useState<string | null>(null)

  const byKey = new Map<string, HeatmapCell>(
    data.cells.map((cell) => [`${cell.weekday}-${cell.hour}`, cell]),
  )

  return (
    <div>
      <div className="overflow-x-auto">
        <div className="min-w-[32rem]">
          {/* Hour axis */}
          <div
            className="grid gap-1 pl-10"
            style={{ gridTemplateColumns: `repeat(${data.hours.length}, minmax(0, 1fr))` }}
          >
            {data.hours.map((hour) => (
              <span
                key={hour}
                className="text-center text-[10px] leading-4 text-ink-muted"
                aria-hidden="true"
              >
                {hour % 2 === 1 ? hourLabel(hour) : ''}
              </span>
            ))}
          </div>

          {data.weekdays.map((weekdayLabel, rowIndex) => {
            const weekday = rowIndex + 1
            return (
              <div key={weekdayLabel} className="mt-1 flex items-center gap-1">
                <span className="w-9 shrink-0 text-xs text-ink-muted">{weekdayLabel}</span>
                <div
                  className="grid flex-1 gap-1"
                  style={{
                    gridTemplateColumns: `repeat(${data.hours.length}, minmax(0, 1fr))`,
                  }}
                >
                  {data.hours.map((hour) => {
                    const key = `${weekday}-${hour}`
                    const cell = byKey.get(key)
                    const score = cell?.score ?? null
                    const label =
                      score === null
                        ? `${weekdayLabel} ${hourLabel(hour)}: no sessions`
                        : `${weekdayLabel} ${hourLabel(hour)}: focus quality ${score} out of 100, ` +
                          `${cell?.session_count} session${cell?.session_count === 1 ? '' : 's'}`

                    return (
                      <div
                        key={key}
                        tabIndex={score === null ? -1 : 0}
                        role="img"
                        aria-label={label}
                        title={label}
                        onMouseEnter={() => setHovered(score === null ? null : label)}
                        onMouseLeave={() => setHovered(null)}
                        onFocus={() => setHovered(score === null ? null : label)}
                        onBlur={() => setHovered(null)}
                        className="h-6 rounded-[4px] transition-transform hover:scale-110"
                        style={{
                          backgroundColor: score === null ? EMPTY_CELL : rampColor(score),
                        }}
                      />
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Hover readout, so the matrix is legible without a tooltip library. */}
      <p className="mt-3 min-h-[1.25rem] text-xs text-ink-soft" aria-live="polite">
        {hovered ?? ''}
      </p>

      <div className="mt-1 flex items-center gap-2">
        <span className="text-[10px] text-ink-muted">Lower</span>
        <div className="flex gap-0.5" aria-hidden="true">
          {RAMP.map((color) => (
            <span
              key={color}
              className="h-2.5 w-5 rounded-sm"
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
        <span className="text-[10px] text-ink-muted">Higher focus quality</span>
      </div>
    </div>
  )
}
