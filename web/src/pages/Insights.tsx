/** Insights: four stat cards, the best-hours heatmap, and three bar charts. */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'

import { ErrorState, LoadingRows } from '@/components/AppShell'
import { BarChart } from '@/components/charts/BarChart'
import { BestHoursHeatmap } from '@/components/charts/BestHoursHeatmap'
import { ChartCard } from '@/components/charts/ChartCard'
import { apiRequest } from '@/lib/api'
import { formatDuration } from '@/lib/format'
import type {
  DistractionsResponse,
  EstimatesResponse,
  HeatmapResponse,
  InsightsSummary,
  RangeKey,
  SoundsResponse,
  StatCard,
} from '@/lib/insightTypes'

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: '7d', label: 'Last 7 days' },
  { key: '4w', label: '4 weeks' },
  { key: '3m', label: '3 months' },
]

/** Neutral bar colour for charts whose categories are not entities with colours. */
const NEUTRAL_BAR = '#257DE0'
const WARN_BAR = '#F47230'

function useInsight<T>(endpoint: string, range: RangeKey) {
  return useQuery({
    queryKey: ['insights', endpoint, range],
    queryFn: () => apiRequest<T>(`/insights/${endpoint}?range=${range}`),
  })
}

export default function Insights() {
  const [range, setRange] = useState<RangeKey>('4w')

  const summary = useInsight<InsightsSummary>('summary', range)
  const heatmap = useInsight<HeatmapResponse>('heatmap', range)
  const estimates = useInsight<EstimatesResponse>('estimates', range)
  const distractions = useInsight<DistractionsResponse>('distractions', range)
  const sounds = useInsight<SoundsResponse>('sounds', range)

  const anyError = [summary, heatmap, estimates, distractions, sounds].find(
    (query) => query.isError,
  )

  return (
    <div className="flex flex-col gap-5">
      {/* Filters sit in one row above the charts. */}
      <div
        role="radiogroup"
        aria-label="Date range"
        className="flex gap-1 self-start rounded-control bg-card p-1 ring-1 ring-line"
      >
        {RANGE_OPTIONS.map((option) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={range === option.key}
            onClick={() => setRange(option.key)}
            className={`fl-btn px-3 text-sm ${
              range === option.key
                ? 'bg-accent-wash text-accent'
                : 'text-ink-soft hover:bg-page'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {anyError && (
        <ErrorState
          message={
            anyError.error instanceof Error
              ? anyError.error.message
              : 'Could not load your insights.'
          }
          onRetry={() => {
            void summary.refetch()
            void heatmap.refetch()
            void estimates.refetch()
            void distractions.refetch()
            void sounds.refetch()
          }}
        />
      )}

      {summary.isLoading ? (
        <LoadingRows rows={2} />
      ) : (
        summary.data && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {summary.data.cards.map((card) => (
              <StatTile key={card.key} card={card} />
            ))}
          </div>
        )
      )}

      {heatmap.data && (
        <ChartCard
          headline={heatmap.data.headline}
          caption="Average focus quality (0-100) by weekday and hour, in your timezone."
          empty={heatmap.data.cells.length === 0}
          emptyMessage="Finish a few sessions and check in to see your best hours."
          table={{
            columns: ['Weekday', 'Hour', 'Quality', 'Sessions'],
            rows: heatmap.data.cells.map((cell) => [
              heatmap.data!.weekdays[cell.weekday - 1],
              `${cell.hour}:00`,
              cell.score ?? '-',
              cell.session_count,
            ]),
          }}
        >
          <BestHoursHeatmap data={heatmap.data} />
        </ChartCard>
      )}

      {estimates.data && (
        <ChartCard
          headline={estimates.data.headline}
          caption="Actual time divided by your estimate. Above 1.0x means it took longer."
          empty={estimates.data.bars.length === 0}
          emptyMessage="Estimate a few tasks and focus on them to see this."
          table={{
            columns: ['Project', 'Ratio', 'Planned', 'Actual', 'Tasks'],
            rows: estimates.data.bars.map((bar) => [
              bar.project_name,
              `${bar.ratio}x`,
              formatDuration(bar.planned_minutes),
              formatDuration(bar.actual_minutes),
              bar.task_count,
            ]),
          }}
        >
          <BarChart
            suffix="x"
            reference={1}
            maxSuggestion={1.5}
            data={estimates.data.bars.map((bar) => ({
              label: bar.project_name,
              value: bar.ratio,
              color: bar.project_color,
              tooltip:
                `${bar.ratio}x · planned ${formatDuration(bar.planned_minutes)}, ` +
                `actual ${formatDuration(bar.actual_minutes)} across ${bar.task_count} tasks`,
            }))}
          />
        </ChartCard>
      )}

      {distractions.data && (
        <ChartCard
          headline={distractions.data.headline}
          caption={`Across ${distractions.data.total_sessions} checked-in sessions.`}
          empty={distractions.data.bars.length === 0}
          emptyMessage="No distractions recorded in this range."
          table={{
            columns: ['Distraction', 'Sessions', 'Share'],
            rows: distractions.data.bars.map((bar) => [
              bar.label,
              bar.count,
              `${Math.round(bar.share * 100)}%`,
            ]),
          }}
        >
          <BarChart
            data={distractions.data.bars.map((bar) => ({
              label: bar.label,
              value: bar.count,
              color: WARN_BAR,
              tooltip: `${bar.count} sessions · ${Math.round(bar.share * 100)}% of all sessions`,
            }))}
          />
        </ChartCard>
      )}

      {sounds.data && (
        <ChartCard
          headline={sounds.data.headline}
          caption="Average focus quality for each sound you have actually used."
          empty={sounds.data.bars.length === 0}
          emptyMessage="Pick a focus sound to start comparing."
          table={{
            columns: ['Sound', 'Avg quality', 'Sessions'],
            rows: sounds.data.bars.map((bar) => [
              bar.label,
              bar.average_quality,
              bar.session_count,
            ]),
          }}
        >
          <BarChart
            maxSuggestion={100}
            data={sounds.data.bars.map((bar) => ({
              label: bar.label,
              value: bar.average_quality,
              color: NEUTRAL_BAR,
              tooltip: `${bar.average_quality} out of 100 across ${bar.session_count} sessions`,
            }))}
          />
        </ChartCard>
      )}
    </div>
  )
}

function StatTile({ card }: { card: StatCard }) {
  const Icon =
    card.change_direction === 'up'
      ? ArrowUpRight
      : card.change_direction === 'down'
        ? ArrowDownRight
        : card.change_direction === 'flat'
          ? Minus
          : null

  return (
    <div className="fl-card p-4">
      <p className="fl-label">{card.label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight text-ink">{card.value}</p>

      {card.change_label && (
        <p
          className={`mt-1 flex items-center gap-1 text-xs ${
            card.change_direction === 'up'
              ? 'text-done-fg'
              : card.change_direction === 'down'
                ? 'text-overdue-fg'
                : 'text-ink-muted'
          }`}
        >
          {Icon && <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
          {card.change_label}
        </p>
      )}
      {card.note && <p className="mt-1 text-xs text-ink-muted">{card.note}</p>}
    </div>
  )
}
