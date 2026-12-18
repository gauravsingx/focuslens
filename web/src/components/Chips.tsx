/** Status, date and project chips. Colours come from the Tailwind token set. */
import { formatDateLabel, isOverdue, STATUS_LABELS } from '@/lib/format'
import type { TaskStatus } from '@/lib/types'

const STATUS_CLASSES: Record<TaskStatus, string> = {
  in_progress: 'bg-progress-bg text-progress-fg',
  not_started: 'bg-pending-bg text-pending-fg',
  done: 'bg-done-bg text-done-fg',
}

export function StatusChip({ status }: { status: TaskStatus }) {
  return <span className={`fl-chip ${STATUS_CLASSES[status]}`}>{STATUS_LABELS[status]}</span>
}

export function DateChip({ dueDate, today }: { dueDate: string; today: string }) {
  const overdue = isOverdue(dueDate, today)
  return (
    <span
      className={`fl-chip ${overdue ? 'bg-overdue-bg text-overdue-fg' : 'bg-datechip-bg text-datechip-fg'}`}
    >
      {overdue ? 'Overdue · ' : ''}
      {formatDateLabel(dueDate, today)}
    </span>
  )
}

export function ProjectDot({ color, className = '' }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: color }}
    />
  )
}

export function CountBadge({ count }: { count: number }) {
  return (
    <span className="fl-chip bg-pending-bg px-2 py-0.5 text-xs text-pending-fg">{count}</span>
  )
}
