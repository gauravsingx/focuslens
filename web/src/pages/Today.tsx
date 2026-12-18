/** The Today screen: greeting, summary chips, quick add, reality check, tasks. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { ActiveProjects } from '@/components/ActiveProjects'
import { CountBadge } from '@/components/Chips'
import { FocusCard } from '@/components/FocusCard'
import { EmptyState, ErrorState, LoadingRows } from '@/components/AppShell'
import { QuickAdd } from '@/components/QuickAdd'
import type { QuickAddPayload } from '@/components/QuickAdd'
import { RealityCheckBar } from '@/components/RealityCheckBar'
import { TaskCard } from '@/components/TaskCard'
import { apiRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatFullDate } from '@/lib/format'
import type { Project, Task, TodayResponse } from '@/lib/types'

interface TodayProps {
  /** Supplied by the shell so the task being focused on gets a blue border. */
  activeTaskId: string | null
  onStartFocus: (task: Task) => void
  /** Opens the timer panel, for a focus session with no task attached. */
  onOpenTimer: () => void
}

export default function Today({ activeTaskId, onStartFocus, onOpenTimer }: TodayProps) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  // The quick-add box offers these as one-tap project chips.
  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<Project[]>('/projects'),
  })

  const todayQuery = useQuery({
    queryKey: ['today'],
    queryFn: () => apiRequest<TodayResponse>('/today'),
  })

  /** Anything that changes tasks invalidates both Today and the task list. */
  function invalidateTasks() {
    void queryClient.invalidateQueries({ queryKey: ['today'] })
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })
    void queryClient.invalidateQueries({ queryKey: ['projects'] })
  }

  const quickAdd = useMutation({
    mutationFn: (payload: QuickAddPayload) =>
      apiRequest<Task>('/tasks/quick-add', { method: 'POST', body: payload }),
    onSuccess: invalidateTasks,
  })

  const toggleDone = useMutation({
    mutationFn: (task: Task) =>
      apiRequest<Task>(`/tasks/${task.id}`, {
        method: 'PATCH',
        body: { status: task.status === 'done' ? 'not_started' : 'done' },
      }),
    onSuccess: invalidateTasks,
  })

  const trimPlan = useMutation({
    mutationFn: async (taskIds: string[]) => {
      const data = todayQuery.data
      if (!data) return
      const tomorrow = new Date(`${data.date}T00:00:00`)
      tomorrow.setDate(tomorrow.getDate() + 1)
      const dueDate = tomorrow.toISOString().slice(0, 10)
      // Moved one at a time so a single failure does not leave a half-moved plan.
      for (const id of taskIds) {
        await apiRequest(`/tasks/${id}`, { method: 'PATCH', body: { due_date: dueDate } })
      }
    },
    onSuccess: invalidateTasks,
  })

  if (todayQuery.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <div className="h-16 animate-pulse rounded-card bg-card" />
        <LoadingRows rows={3} />
      </div>
    )
  }

  if (todayQuery.isError || !todayQuery.data) {
    return (
      <ErrorState
        message={
          todayQuery.error instanceof Error
            ? todayQuery.error.message
            : 'Could not load your day.'
        }
        onRetry={() => void todayQuery.refetch()}
      />
    )
  }

  const data = todayQuery.data
  const openTasks = data.sections.flatMap((section) => section.tasks)

  // Only the counts that mean something right now: a zero overdue count is
  // noise, so it is dropped rather than shown as a reassuring nought.
  const summaryChips = [
    { label: 'Due today', value: String(data.summary.due_today), show: true },
    {
      label: 'Overdue',
      value: String(data.summary.overdue),
      show: data.summary.overdue > 0,
      alarming: true,
    },
    { label: 'In progress', value: String(data.summary.in_progress), show: true },
    { label: 'Done today', value: String(data.summary.done_today), show: true },
    { label: 'Focus', value: data.summary.focus_label, show: true },
  ].filter((chip) => chip.show)

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
      {/* ---- the main column ---- */}
      <div className="flex min-w-0 flex-col gap-6">
        <section>
          <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[32px]">
            Good {data.greeting}, {data.name}
          </h2>
          <p className="mt-1 text-sm text-ink-muted">{formatFullDate(data.date)}</p>

          <div className="mt-4 flex flex-wrap gap-2">
            {summaryChips.map((chip) => (
              <span
                key={chip.label}
                className={`fl-chip border ${
                  chip.alarming
                    ? 'border-overdue-fg/30 bg-overdue-bg text-overdue-fg'
                    : 'border-line bg-card text-ink-soft'
                }`}
              >
                {chip.label}
                <span className={chip.alarming ? 'font-semibold' : 'font-semibold text-ink'}>
                  {chip.value}
                </span>
              </span>
            ))}
          </div>
        </section>

        <QuickAdd
          pending={quickAdd.isPending}
          projects={projects}
          onAdd={async (payload) => {
            await quickAdd.mutateAsync(payload)
          }}
        />

        <RealityCheckBar
          check={data.reality_check}
          trimming={trimPlan.isPending}
          onTrimPlan={() => trimPlan.mutate(data.reality_check.suggested_task_ids)}
        />

        {data.sections.map((section) => (
          <section key={section.key}>
            <div className="mb-2 flex items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">{section.title}</h3>
              <CountBadge count={section.count} />
            </div>

            {section.tasks.length === 0 ? (
              <EmptyState
                message={
                  section.key === 'today'
                    ? 'Nothing due today. Add a task above to get started.'
                    : section.key === 'in_progress'
                      ? 'No task in progress. Press play on a task to start focusing.'
                      : 'Nothing scheduled ahead.'
                }
              />
            ) : (
              <ul className="flex flex-col gap-2">
                {section.tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    today={data.date}
                    isFocused={task.id === activeTaskId}
                    busy={toggleDone.isPending}
                    onToggleDone={(t) => toggleDone.mutate(t)}
                    onStartFocus={onStartFocus}
                  />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* ---- the rail. Below the tasks on narrow screens, beside them on wide. ---- */}
      <aside className="flex flex-col gap-4">
        <FocusCard
          label={data.summary.focus_label}
          minutesToday={data.summary.focus_minutes_today}
          week={data.focus_week}
          defaultMinutes={user?.default_focus_minutes ?? 25}
          onStart={onOpenTimer}
        />
        <ActiveProjects projects={projects} openTasks={openTasks} />
      </aside>
    </div>
  )
}
