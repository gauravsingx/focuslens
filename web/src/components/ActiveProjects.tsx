/** The projects rail card: each project with how many tasks are still open.
 *
 * The counts come from the open tasks the Today screen already holds, so this
 * adds no request of its own.
 */
import { Link } from 'react-router-dom'

import { ProjectDot } from '@/components/Chips'
import type { Project, Task } from '@/lib/types'

export function ActiveProjects({
  projects,
  openTasks,
}: {
  projects: Project[]
  openTasks: Task[]
}) {
  const openByProject = new Map<string, number>()
  for (const task of openTasks) {
    if (!task.project) continue
    openByProject.set(task.project.id, (openByProject.get(task.project.id) ?? 0) + 1)
  }

  // Busiest first; a project with nothing open still appears, but last.
  const ordered = [...projects].sort(
    (a, b) => (openByProject.get(b.id) ?? 0) - (openByProject.get(a.id) ?? 0),
  )

  return (
    <section className="fl-card p-4" aria-labelledby="projects-card-heading">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="projects-card-heading" className="text-sm font-semibold text-ink">
          Projects
        </h2>
        <Link
          to="/tasks"
          className="text-xs font-medium text-accent-text transition-colors hover:underline"
        >
          All tasks
        </Link>
      </div>

      {ordered.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">
          No projects yet. Add one from the sidebar to group your work.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-0.5">
          {ordered.map((project) => {
            const open = openByProject.get(project.id) ?? 0
            return (
              <li key={project.id}>
                <Link
                  to={`/tasks?project=${project.id}`}
                  className="flex min-h-touch items-center gap-2.5 rounded-control px-2 text-sm
                             text-ink-soft transition-colors hover:bg-hover hover:text-ink"
                >
                  <ProjectDot color={project.color} />
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  <span className={open > 0 ? 'text-ink-muted' : 'text-ink-faint'}>
                    {open > 0 ? open : '—'}
                    <span className="sr-only"> open {open === 1 ? 'task' : 'tasks'}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
