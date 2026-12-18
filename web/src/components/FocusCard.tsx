/** The focus summary in the right rail: today's total, the week, and a way in.
 *
 * The week strip is real data — completed focus minutes per day, from the
 * Today endpoint — rather than a decorative row of letters. Bars are drawn
 * relative to the best day of that week, so a quiet week still reads.
 */
import { Play } from 'lucide-react'

import type { FocusDay } from '@/lib/types'

interface FocusCardProps {
  label: string
  minutesToday: number
  week: FocusDay[]
  defaultMinutes: number
  onStart: () => void
}

export function FocusCard({
  label,
  minutesToday,
  week,
  defaultMinutes,
  onStart,
}: FocusCardProps) {
  const best = Math.max(...week.map((day) => day.minutes), 0)

  return (
    <section className="fl-card p-4" aria-labelledby="focus-card-heading">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="focus-card-heading" className="text-sm font-semibold text-ink">
          Focus
        </h2>
        <span className="text-xs text-ink-faint">this week</span>
      </div>

      <p className="mt-2 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tracking-[-0.04em] text-ink">{label}</span>
        <span className="text-sm text-ink-muted">
          {minutesToday > 0 ? 'focused today' : 'no sessions yet'}
        </span>
      </p>

      <ol className="mt-4 flex items-end justify-between gap-1" aria-label="Focus minutes by day">
        {week.map((day) => {
          // A day with any focus always shows a visible stub, so "a little"
          // never looks the same as "none".
          const height = day.minutes === 0 ? 0 : Math.max(8, (day.minutes / best) * 36)
          return (
            <li key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
              <span className="flex h-9 items-end" aria-hidden="true">
                <span
                  className={`w-full min-w-[10px] rounded-sm transition-all ${
                    day.is_today ? 'bg-accent' : 'bg-accent/40'
                  }`}
                  style={{ height: `${height}px` }}
                />
              </span>
              <span
                className={`text-[11px] ${
                  day.is_today ? 'font-semibold text-ink' : 'text-ink-faint'
                }`}
              >
                {day.initial}
                <span className="sr-only">
                  {' '}
                  {day.minutes} minutes on {day.date}
                </span>
              </span>
            </li>
          )
        })}
      </ol>

      <button type="button" onClick={onStart} className="fl-btn-secondary mt-4 w-full">
        <Play className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
        Start a {defaultMinutes}-minute focus
      </button>
    </section>
  )
}
