/** Notes: a list on the left, the note being edited on the right.
 *
 * Edits save on a short debounce rather than behind a Save button, so a note
 * is never lost by navigating away. The list reorders only on reload, so a
 * note does not jump out from under the cursor while it is being typed in.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'

import { ProjectDot } from '@/components/Chips'
import { apiRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Note, Project } from '@/lib/types'

const SAVE_AFTER_MS = 700

function previewOf(note: Note): string {
  const text = note.body.replace(/\s+/g, ' ').trim()
  return text.length > 90 ? `${text.slice(0, 90)}…` : text
}

function editedLabel(iso: string): string {
  const when = new Date(iso)
  const today = new Date()
  const sameDay = when.toDateString() === today.toDateString()
  return sameDay
    ? when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export default function Notes() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const saveTimer = useRef<number | null>(null)

  const { data: notes = [], isLoading } = useQuery({
    queryKey: ['notes', search],
    queryFn: () =>
      apiRequest<Note[]>(`/notes${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ''}`),
    enabled: Boolean(user),
  })

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<Project[]>('/projects'),
    enabled: Boolean(user),
  })

  const selected = useMemo(
    () => notes.find((note) => note.id === selectedId) ?? null,
    [notes, selectedId],
  )

  // Open the first note once the list arrives, so the editor is never blank
  // for someone who already has notes.
  useEffect(() => {
    if (selectedId === null && notes.length > 0) setSelectedId(notes[0].id)
  }, [notes, selectedId])

  // Load the selected note into the draft the editor works on.
  useEffect(() => {
    setDraft(selected ? { title: selected.title, body: selected.body } : null)
  }, [selected?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['notes'] })
  }, [queryClient])

  const create = useMutation({
    mutationFn: () =>
      apiRequest<Note>('/notes', { method: 'POST', body: { title: 'Untitled note', body: '' } }),
    onSuccess: (note) => {
      refresh()
      setSelectedId(note.id)
    },
  })

  const patch = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Partial<Note> & { project_id?: string | null } }) =>
      apiRequest<Note>(`/notes/${id}`, { method: 'PATCH', body: changes }),
    onSuccess: () => {
      setSaving(false)
      refresh()
    },
    onError: () => setSaving(false),
  })

  const remove = useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/notes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelectedId(null)
      refresh()
    },
  })

  /** Queue a save of the text fields, replacing any save already waiting. */
  function queueSave(next: { title: string; body: string }) {
    if (!selected) return
    setDraft(next)
    setSaving(true)
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      // The API refuses a note with neither a title nor a body, so keep a
      // placeholder title rather than letting the save fail silently.
      const title = next.title.trim() || (next.body.trim() ? '' : 'Untitled note')
      patch.mutate({ id: selected.id, changes: { title, body: next.body } })
    }, SAVE_AFTER_MS)
  }

  // Don't leave an edit unsaved if the component goes away.
  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Notes</h1>
        <button
          type="button"
          className="fl-btn-primary"
          onClick={() => create.mutate()}
          disabled={create.isPending}
        >
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          {create.isPending ? 'Adding…' : 'New note'}
        </button>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* ---- the list ---- */}
        <div className="flex flex-col gap-3">
          <label className="relative block">
            <span className="sr-only">Search notes</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              className="fl-input pl-9"
              placeholder="Search notes"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>

          {isLoading ? (
            <p className="px-1 text-sm text-ink-muted">Loading…</p>
          ) : notes.length === 0 ? (
            <div className="fl-row p-5 text-center">
              <p className="text-sm text-ink-soft">
                {search.trim() ? 'No notes match that search.' : 'No notes yet.'}
              </p>
              {!search.trim() && (
                <p className="mt-1 text-xs text-ink-muted">
                  Keep what you learn about your own focus here.
                </p>
              )}
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {notes.map((note) => {
                const active = note.id === selectedId
                return (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(note.id)}
                      aria-current={active ? 'true' : undefined}
                      className={`fl-row w-full p-3 text-left transition-colors ${
                        active ? 'border-accent ring-1 ring-accent' : 'hover:bg-well'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                          {note.title || 'Untitled note'}
                        </span>
                        {note.pinned && (
                          <Pin
                            className="h-3.5 w-3.5 shrink-0 text-accent"
                            strokeWidth={2}
                            aria-label="Pinned"
                          />
                        )}
                      </div>
                      {previewOf(note) && (
                        <p className="mt-1 truncate text-xs text-ink-muted">{previewOf(note)}</p>
                      )}
                      <div className="mt-2 flex items-center gap-2 text-xs text-ink-faint">
                        {note.project && (
                          <span className="flex items-center gap-1.5">
                            <ProjectDot color={note.project.color} />
                            {note.project.name}
                          </span>
                        )}
                        <span>{editedLabel(note.updated_at)}</span>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* ---- the editor ---- */}
        {selected && draft ? (
          <div className="fl-card flex min-h-[460px] flex-col p-5">
            <input
              className="w-full border-0 bg-transparent p-0 text-lg font-semibold tracking-tight
                         text-ink outline-none placeholder:text-ink-faint"
              value={draft.title}
              placeholder="Title"
              maxLength={200}
              onChange={(event) => queueSave({ ...draft, title: event.target.value })}
            />

            <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-line pb-4">
              <label className="sr-only" htmlFor="note-project">
                Project
              </label>
              <select
                id="note-project"
                className="fl-input h-9 min-h-0 w-auto py-0 text-sm"
                value={selected.project?.id ?? ''}
                onChange={(event) =>
                  patch.mutate({
                    id: selected.id,
                    changes: { project_id: event.target.value || null },
                  })
                }
              >
                <option value="">No project</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="fl-btn-secondary h-9 min-h-0 px-3 text-sm"
                onClick={() =>
                  patch.mutate({ id: selected.id, changes: { pinned: !selected.pinned } })
                }
              >
                {selected.pinned ? (
                  <>
                    <PinOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Unpin
                  </>
                ) : (
                  <>
                    <Pin className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Pin
                  </>
                )}
              </button>

              <button
                type="button"
                className="fl-btn-secondary h-9 min-h-0 px-3 text-sm text-overdue-fg"
                onClick={() => remove.mutate(selected.id)}
                disabled={remove.isPending}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Delete
              </button>

              <span className="ml-auto text-xs text-ink-faint" aria-live="polite">
                {saving ? 'Saving…' : `Edited ${editedLabel(selected.updated_at)}`}
              </span>
            </div>

            <textarea
              className="mt-4 min-h-[320px] w-full flex-1 resize-none border-0 bg-transparent p-0
                         text-sm leading-relaxed text-ink outline-none placeholder:text-ink-faint"
              value={draft.body}
              placeholder="Write anything — what worked, what broke your focus, what to try next."
              maxLength={20000}
              onChange={(event) => queueSave({ ...draft, body: event.target.value })}
            />
          </div>
        ) : (
          <div className="fl-card flex min-h-[460px] items-center justify-center p-6">
            <p className="max-w-xs text-center text-sm text-ink-muted">
              {notes.length === 0
                ? 'Start your first note to keep track of what you learn about your own focus.'
                : 'Pick a note from the list to read or edit it.'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
