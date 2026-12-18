/** The notes filed under one project, shown beneath that project's tasks.
 *
 * Opening a project from the sidebar should show everything in it, not only
 * the tasks — a note written "in Admin" was previously invisible unless you
 * went to the Notes page and read every note. This is a read-only summary;
 * editing happens on the Notes page, which this links into.
 */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight, Plus, StickyNote } from 'lucide-react'

import { apiRequest } from '@/lib/api'
import { noteTheme } from '@/lib/noteThemes'
import type { Note, Project } from '@/lib/types'

/** How many to show before pointing at the full list. */
const PREVIEW_LIMIT = 4

function previewOf(note: Note): string {
  const text = note.body.replace(/\s+/g, ' ').trim()
  return text.length > 120 ? `${text.slice(0, 120)}…` : text
}

export function ProjectNotes({ project }: { project: Project }) {
  const { data: notes = [], isLoading } = useQuery({
    queryKey: ['notes', project.id, ''],
    queryFn: () => apiRequest<Note[]>(`/notes?project_id=${project.id}`),
  })

  const shown = notes.slice(0, PREVIEW_LIMIT)

  return (
    <section aria-labelledby="project-notes-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2
          id="project-notes-heading"
          className="flex items-center gap-2 text-sm font-semibold text-ink"
        >
          <StickyNote className="h-4 w-4 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
          Notes in {project.name}
          {notes.length > 0 && (
            <span className="fl-badge-tag" aria-hidden="true">
              {notes.length}
            </span>
          )}
        </h2>
        <Link
          to={`/notes?project=${project.id}`}
          className="inline-flex min-h-touch items-center gap-1.5 rounded-control px-2 text-sm
                     font-medium text-accent-text transition-colors hover:bg-accent-wash"
        >
          {notes.length > 0 ? 'Open in Notes' : 'Add a note'}
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
        </Link>
      </div>

      {isLoading ? (
        <p className="px-1 text-sm text-ink-muted">Loading notes…</p>
      ) : notes.length === 0 ? (
        <Link
          to={`/notes?project=${project.id}`}
          className="fl-row flex min-h-touch items-center justify-center gap-2 p-4 text-sm
                     text-ink-muted transition-colors hover:bg-well hover:text-ink"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          No notes in {project.name} yet — write the first one
        </Link>
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2">
            {shown.map((note) => {
              const theme = noteTheme(note.theme)
              return (
                <li key={note.id}>
                  <Link
                    to={`/notes?project=${project.id}`}
                    className="block h-full rounded-frame border p-3 shadow-card
                               transition-transform hover:-translate-y-0.5"
                    style={{ background: theme.surface, borderColor: theme.border }}
                  >
                    <p
                      className="truncate text-sm font-medium"
                      style={{ color: theme.ink }}
                    >
                      {note.title || 'Untitled note'}
                    </p>
                    {previewOf(note) && (
                      <p
                        className="mt-1 line-clamp-2 text-xs leading-relaxed"
                        style={{ color: theme.inkMuted }}
                      >
                        {previewOf(note)}
                      </p>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
          {notes.length > shown.length && (
            <Link
              to={`/notes?project=${project.id}`}
              className="px-1 text-sm font-medium text-accent-text hover:underline"
            >
              {notes.length - shown.length} more in {project.name}
            </Link>
          )}
        </>
      )}
    </section>
  )
}
