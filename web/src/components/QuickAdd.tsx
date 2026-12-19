/**
 * The "+ Add a task…" box.
 *
 * The line itself is parsed on the server, so this component shows a hint of
 * what the tokens mean and sends the raw text. The three pickers below are
 * *defaults*, not a second way of saying the same thing: the server applies
 * them only where the typed line was silent, so `!today` still wins over the
 * date picker and the parser stays in one place.
 */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CalendarDays, Clock, FolderOpen, Plus, SlidersHorizontal, X } from 'lucide-react'

import { ProjectDot } from '@/components/Chips'
import type { Project } from '@/lib/types'

export interface QuickAddPayload {
  text: string
  project_id?: string | null
  estimate_minutes?: number | null
  due_date?: string | null
}

interface QuickAddProps {
  onAdd: (payload: QuickAddPayload) => Promise<void>
  pending: boolean
  projects?: Project[]
  /** Pre-selects a project, e.g. when the task list is filtered to one. */
  defaultProjectId?: string | null
}

const HINTS = [
  { token: '#project', meaning: 'sets the project' },
  { token: '~45m', meaning: 'sets the estimate' },
  { token: '!today', meaning: 'sets the due date' },
]

/** Estimates offered as one tap each. Anything else goes in the number box. */
const QUICK_ESTIMATES = [15, 25, 45, 60, 90]

function isoDay(offsetDays: number): string {
  const day = new Date()
  day.setDate(day.getDate() + offsetDays)
  // Built from the local calendar date, so "today" means the user's today.
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(
    day.getDate(),
  ).padStart(2, '0')}`
}

export function QuickAdd({ onAdd, pending, projects = [], defaultProjectId }: QuickAddProps) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [projectId, setProjectId] = useState<string>(defaultProjectId ?? '')
  const [estimate, setEstimate] = useState<number | null>(null)
  const [dueDate, setDueDate] = useState<string>('')
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  // Follow the list's project filter, so adding inside a project files it there.
  useEffect(() => {
    setProjectId(defaultProjectId ?? '')
  }, [defaultProjectId])

  // The details panel closes on a click away or on Escape, the same as the
  // focus panel and the reminders menu. It sits inside the quick-add card, so
  // "away" means outside the card, not outside the panel: clicking the input
  // or the Add button beside it should not shut the pickers you just set.
  useEffect(() => {
    if (!detailsOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (!formRef.current?.contains(event.target as Node)) setDetailsOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDetailsOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [detailsOpen])

  const hasDetails = Boolean(projectId) || estimate !== null || Boolean(dueDate)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || pending) return

    setError(null)
    try {
      await onAdd({
        text: trimmed,
        project_id: projectId || null,
        estimate_minutes: estimate,
        due_date: dueDate || null,
      })
      setText('')
      setEstimate(null)
      setDueDate('')
      // Keep the project, since several tasks in a row usually share one.
      inputRef.current?.focus()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add that task.')
    }
  }

  const today = isoDay(0)
  const tomorrow = isoDay(1)

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="fl-card p-3">
      <div className="flex items-center gap-2">
        <Plus
          className="ml-1 h-4 w-4 shrink-0 text-ink-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Add a task…"
          aria-label="Add a task"
          className="min-h-touch flex-1 bg-transparent text-sm text-ink outline-none
                     placeholder:text-ink-muted"
        />
        <button
          type="button"
          onClick={() => setDetailsOpen((open) => !open)}
          aria-expanded={detailsOpen}
          aria-controls="quick-add-details"
          title="Set a project, estimate or due date"
          className={`flex min-h-touch min-w-touch items-center justify-center gap-1.5
                      rounded-control px-2 text-sm font-medium transition-colors ${
                        detailsOpen || hasDetails
                          ? 'bg-accent-wash text-accent'
                          : 'text-ink-muted hover:bg-page hover:text-ink'
                      }`}
        >
          <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span className="sr-only">Details</span>
          {hasDetails && !detailsOpen && (
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
          )}
        </button>
        <button type="submit" className="fl-btn-primary" disabled={pending || !text.trim()}>
          {pending ? 'Adding…' : 'Add'}
        </button>
      </div>

      {detailsOpen && (
        <div
          id="quick-add-details"
          className="mt-3 flex flex-col gap-3 border-t border-line pt-3"
        >
          {/* ---- due date ---- */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="fl-label flex w-20 items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Due
            </span>
            <div role="group" aria-label="Due date" className="flex flex-wrap items-center gap-2">
              <ChoiceChip active={dueDate === today} onClick={() => setDueDate(today)}>
                Today
              </ChoiceChip>
              <ChoiceChip active={dueDate === tomorrow} onClick={() => setDueDate(tomorrow)}>
                Tomorrow
              </ChoiceChip>
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                aria-label="Due on a specific date"
                className="fl-input h-9 min-h-0 w-auto py-0 text-sm"
              />
              {dueDate && (
                <ClearButton label="Clear due date" onClick={() => setDueDate('')} />
              )}
            </div>
          </div>

          {/* ---- estimate ---- */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="fl-label flex w-20 items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Estimate
            </span>
            <div role="group" aria-label="Estimate" className="flex flex-wrap items-center gap-2">
              {QUICK_ESTIMATES.map((minutes) => (
                <ChoiceChip
                  key={minutes}
                  active={estimate === minutes}
                  onClick={() => setEstimate(minutes)}
                >
                  {minutes}m
                </ChoiceChip>
              ))}
              <input
                type="number"
                min={1}
                max={1440}
                value={estimate ?? ''}
                placeholder="min"
                aria-label="Estimate in minutes"
                onChange={(event) => {
                  const value = Number(event.target.value)
                  setEstimate(event.target.value && value > 0 ? value : null)
                }}
                className="fl-input h-9 min-h-0 w-20 py-0 text-sm"
              />
              {estimate !== null && (
                <ClearButton label="Clear estimate" onClick={() => setEstimate(null)} />
              )}
            </div>
          </div>

          {/* ---- project ---- */}
          {projects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="fl-label flex w-20 items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Project
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {projects.map((project) => (
                  <ChoiceChip
                    key={project.id}
                    active={projectId === project.id}
                    onClick={() => setProjectId(projectId === project.id ? '' : project.id)}
                  >
                    <ProjectDot color={project.color} />
                    {project.name}
                  </ChoiceChip>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <p className="mt-1 px-1 text-xs text-ink-muted">
        {HINTS.map((hint, index) => (
          <span key={hint.token}>
            {index > 0 && <span className="mx-1.5 text-line-strong">·</span>}
            <code className="rounded bg-page px-1 py-0.5 font-medium text-ink-soft">
              {hint.token}
            </code>{' '}
            {hint.meaning}
          </span>
        ))}
      </p>

      {error && (
        <p role="alert" className="mt-2 px-1 text-xs text-overdue-fg">
          {error}
        </p>
      )}
    </form>
  )
}

function ChoiceChip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm
                  font-medium transition-colors active:scale-[0.97] ${
                    active
                      ? 'border-accent bg-accent-wash text-accent'
                      : 'border-line-strong bg-card text-ink-soft hover:bg-page'
                  }`}
    >
      {children}
    </button>
  )
}

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-9 w-9 items-center justify-center rounded-control text-ink-muted
                 transition-colors hover:bg-page hover:text-ink"
    >
      <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
    </button>
  )
}
