/** Shown only when today's plan is bigger than the user's usual capacity. */
import { TriangleAlert } from 'lucide-react'

import type { RealityCheck } from '@/lib/types'

interface RealityCheckBarProps {
  check: RealityCheck
  onTrimPlan: () => void
  trimming: boolean
}

export function RealityCheckBar({ check, onTrimPlan, trimming }: RealityCheckBarProps) {
  if (!check.over_capacity || !check.message) return null

  const movable = check.suggested_task_ids.length

  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-card bg-reality-bg p-4 text-reality-fg
                 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <p className="text-sm">{check.message}</p>
      </div>

      {movable > 0 && (
        <button
          type="button"
          onClick={onTrimPlan}
          disabled={trimming}
          className="fl-btn shrink-0 border border-reality-fg/25 bg-card/70 px-4 text-reality-fg
                     hover:bg-card"
        >
          {trimming ? 'Moving…' : `Trim plan (${movable})`}
        </button>
      )}
    </div>
  )
}
