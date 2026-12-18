/** Weekly reports: the newest at the top, each a few plain sentences. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'

import { EmptyState, ErrorState, LoadingRows } from '@/components/AppShell'
import { apiRequest } from '@/lib/api'
import { parseDateOnly } from '@/lib/format'

interface WeeklyReport {
  id: string
  week_start: string
  sentences: string[]
  created_at: string
}

function weekLabel(weekStart: string): string {
  const start = parseDateOnly(weekStart)
  const end = new Date(start)
  end.setDate(end.getDate() + 6)
  const month = (date: Date) => date.toLocaleDateString(undefined, { month: 'short' })

  // Within one month: "Dec 7 – 13, 2026". Across two: "Nov 30 – Dec 6, 2026".
  if (start.getMonth() === end.getMonth()) {
    return `${month(start)} ${start.getDate()} – ${end.getDate()}, ${end.getFullYear()}`
  }
  return (
    `${month(start)} ${start.getDate()} – ` +
    `${month(end)} ${end.getDate()}, ${end.getFullYear()}`
  )
}

export default function Reports() {
  const queryClient = useQueryClient()

  const reportsQuery = useQuery({
    queryKey: ['reports'],
    queryFn: () => apiRequest<WeeklyReport[]>('/reports'),
  })

  const generate = useMutation({
    mutationFn: () => apiRequest('/reports/generate', { method: 'POST', body: {} }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports'] }),
  })

  if (reportsQuery.isLoading) return <LoadingRows rows={3} />

  if (reportsQuery.isError) {
    return (
      <ErrorState
        message={
          reportsQuery.error instanceof Error
            ? reportsQuery.error.message
            : 'Could not load your reports.'
        }
        onRetry={() => void reportsQuery.refetch()}
      />
    )
  }

  const reports = reportsQuery.data ?? []

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">
          A short read on each finished week, written from your own sessions.
          A new one is generated every Sunday night.
        </p>
        <button
          type="button"
          className="fl-btn-secondary shrink-0"
          disabled={generate.isPending}
          onClick={() => generate.mutate()}
        >
          <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          {generate.isPending ? 'Generating…' : 'Generate latest'}
        </button>
      </div>

      {generate.isError && (
        <p role="alert" className="text-sm text-overdue-fg">
          {generate.error instanceof Error
            ? generate.error.message
            : 'Could not generate a report.'}
        </p>
      )}

      {reports.length === 0 ? (
        <EmptyState message="No reports yet. Finish a week of focus sessions, or press Generate latest." />
      ) : (
        <ul className="flex flex-col gap-3">
          {reports.map((report) => (
            <li key={report.id} className="fl-card p-5">
              <h2 className="text-sm font-semibold text-ink">
                Week of {weekLabel(report.week_start)}
              </h2>
              <ul className="mt-3 flex flex-col gap-2">
                {report.sentences.map((sentence, index) => (
                  <li key={index} className="flex gap-2.5 text-sm text-ink-soft">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                    />
                    <span>{sentence}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
