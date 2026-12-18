/** The full task list, with status and project filters. */
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'

import { ListTodo } from 'lucide-react'

import { EmptyState, ErrorState, LoadingRows } from '@/components/AppShell'
import { ProjectDot } from '@/components/Chips'
import { ProjectNotes } from '@/components/ProjectNotes'
import { QuickAdd } from '@/components/QuickAdd'
import type { QuickAddPayload } from '@/components/QuickAdd'
import { TaskCard } from '@/components/TaskCard'
import { apiRequest } from '@/lib/api'
import type { Project, Task, TaskStatus } from '@/lib/types'

const STATUS_FILTERS: { key: TaskStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'not_started', label: 'Not started' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'done', label: 'Done' },
]

interface TasksProps {
  activeTaskId: string | null
  onStartFocus: (task: Task) => void
}

export default function Tasks({ activeTaskId, onStartFocus }: TasksProps) {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [status, setStatus] = useState<TaskStatus | 'all'>('all')

  const projectId = searchParams.get('project')
  const today = useMemo(() => new Date().toISOString().slice(0, 10), [])

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<Project[]>('/projects'),
  })

  const query = new URLSearchParams()
  if (status !== 'all') query.set('status', status)
  if (projectId) query.set('project_id', projectId)

  const tasksQuery = useQuery({
    queryKey: ['tasks', status, projectId],
    queryFn: () => apiRequest<Task[]>(`/tasks?${query.toString()}`),
  })

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })
    void queryClient.invalidateQueries({ queryKey: ['today'] })
    void queryClient.invalidateQueries({ queryKey: ['projects'] })
  }

  const quickAdd = useMutation({
    mutationFn: (payload: QuickAddPayload) =>
      apiRequest<Task>('/tasks/quick-add', { method: 'POST', body: payload }),
    onSuccess: invalidate,
  })

  const toggleDone = useMutation({
    mutationFn: (task: Task) =>
      apiRequest<Task>(`/tasks/${task.id}`, {
        method: 'PATCH',
        body: { status: task.status === 'done' ? 'not_started' : 'done' },
      }),
    onSuccess: invalidate,
  })

  const activeProject = projects.find((project) => project.id === projectId) ?? null

  return (
    <div className="flex flex-col gap-5">
      <QuickAdd
        pending={quickAdd.isPending}
        projects={projects}
        defaultProjectId={projectId}
        onAdd={async (payload) => {
          await quickAdd.mutateAsync(payload)
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div
          role="radiogroup"
          aria-label="Filter by status"
          className="flex gap-1 rounded-control bg-card p-1 ring-1 ring-line"
        >
          {STATUS_FILTERS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={status === option.key}
              onClick={() => setStatus(option.key)}
              className={`fl-btn px-3 text-sm ${
                status === option.key
                  ? 'bg-accent-wash text-accent'
                  : 'text-ink-soft hover:bg-page'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {activeProject && (
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className="fl-chip border border-line-strong bg-card text-ink-soft hover:bg-page"
          >
            <ProjectDot color={activeProject.color} />
            {activeProject.name}
            <span aria-hidden="true" className="ml-0.5 text-ink-muted">
              ×
            </span>
            <span className="sr-only">Clear project filter</span>
          </button>
        )}
      </div>

      {activeProject && (
        <h2 className="-mb-1 flex items-center gap-2 px-1 text-sm font-semibold text-ink">
          <ListTodo className="h-4 w-4 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
          Tasks in {activeProject.name}
        </h2>
      )}

      {tasksQuery.isLoading ? (
        <LoadingRows rows={4} />
      ) : tasksQuery.isError ? (
        <ErrorState
          message={
            tasksQuery.error instanceof Error
              ? tasksQuery.error.message
              : 'Could not load your tasks.'
          }
          onRetry={() => void tasksQuery.refetch()}
        />
      ) : (tasksQuery.data ?? []).length === 0 ? (
        <EmptyState message="No tasks match these filters." />
      ) : (
        <ul className="flex flex-col gap-2">
          {tasksQuery.data!.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              today={today}
              isFocused={task.id === activeTaskId}
              busy={toggleDone.isPending}
              onToggleDone={(t) => toggleDone.mutate(t)}
              onStartFocus={onStartFocus}
            />
          ))}
        </ul>
      )}

      {/* Everything in a project, not only its tasks. Without this, a note
          written under Admin was invisible from the Admin view. */}
      {activeProject && (
        <div className="mt-2 border-t border-line pt-5">
          <ProjectNotes project={activeProject} />
        </div>
      )}
    </div>
  )
}
