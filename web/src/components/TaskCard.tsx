/** One task row: checkbox, title, project, estimate, status and date chips. */
import { Play } from 'lucide-react'

import { DateChip, ProjectDot, StatusChip } from '@/components/Chips'
import { formatDuration } from '@/lib/format'
import type { Task } from '@/lib/types'

interface TaskCardProps {
  task: Task
  today: string
  isFocused: boolean
  onToggleDone: (task: Task) => void
  onStartFocus: (task: Task) => void
  busy?: boolean
}

export function TaskCard({
  task,
  today,
  isFocused,
  onToggleDone,
  onStartFocus,
  busy = false,
}: TaskCardProps) {
  const done = task.status === 'done'

  return (
    <li
      className={`fl-row flex items-start gap-3 p-4 transition-colors ${
        isFocused ? 'border-accent' : ''
      }`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
        disabled={busy}
        onClick={() => onToggleDone(task)}
        className="-m-2.5 flex min-h-touch min-w-touch items-center justify-center rounded-control
                   p-2.5 disabled:opacity-50"
      >
        <span
          className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
            done ? 'border-accent bg-accent' : 'border-line-strong bg-card'
          }`}
        >
          {done && (
            <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 text-white" aria-hidden="true">
              <path
                d="M5 10.5l3.2 3.2L15 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium ${done ? 'text-ink-muted line-through' : 'text-ink'}`}>
          {task.title}
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          {task.project && (
            <span className="inline-flex items-center gap-1.5">
              <ProjectDot color={task.project.color} />
              {task.project.name}
            </span>
          )}
          {task.estimate_minutes !== null && (
            <span>{formatDuration(task.estimate_minutes)}</span>
          )}
          <StatusChip status={task.status} />
          {task.due_date && <DateChip dueDate={task.due_date} today={today} />}
        </div>
      </div>

      {!done && (
        <button
          type="button"
          onClick={() => onStartFocus(task)}
          disabled={busy}
          aria-label={`Start a focus session on "${task.title}"`}
          className="fl-btn-ghost min-w-touch px-3 text-accent hover:bg-accent-wash"
        >
          <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </li>
  )
}
