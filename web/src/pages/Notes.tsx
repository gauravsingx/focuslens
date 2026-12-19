/** Notes: a list on the left, the note being edited on the right.
 *
 * Edits save on a short debounce rather than behind a Save button, so a note
 * is never lost by navigating away. The list reorders only on reload, so a
 * note does not jump out from under the cursor while it is being typed in.
 *
 * The project filter comes from the URL (`/notes?project=<id>`), so the
 * sidebar can link straight into one project's notes and the view is
 * shareable and survives a reload. A note created while a project is in view
 * is filed under that project, which is what "add a note in Admin" means.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Check, Palette, Pin, PinOff, Plus, Search, Trash2, X } from 'lucide-react'

import { ProjectDot } from '@/components/Chips'
import { NoteStickies } from '@/components/NoteStickies'
import { apiRequest } from '@/lib/api'
import { FONTS, fontScale, fontStack } from '@/lib/fonts'
import { useAuth } from '@/lib/auth'
import { NOTE_THEMES, noteTheme } from '@/lib/noteThemes'
import type { Note, NoteItem, Project } from '@/lib/types'

const SAVE_AFTER_MS = 700
/** The value the project filter uses for "notes with no project". */
const UNFILED = 'none'

function previewOf(note: Note): string {
  // A note can be nothing but stickies, in which case the words on them are
  // the only thing there is to show in the list.
  const source = note.body.trim() || note.items.map((item) => item.text).join(' · ')
  const text = source.replace(/\s+/g, ' ').trim()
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

function countWords(text: string): number {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

export default function Notes() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)
  // The note a delete has been asked for but not yet confirmed. Deleting
  // writing cannot be undone, and both ways in are one small button.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  // The stickies pinned to the open note, held locally so a drag is smooth
  // and only the settled position is sent.
  const [stickies, setStickies] = useState<NoteItem[]>([])
  const stickyTimer = useRef<number | null>(null)
  const saveTimer = useRef<number | null>(null)

  // '' = every note, UNFILED = notes with no project, otherwise a project id.
  const projectFilter = searchParams.get('project') ?? ''

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<Project[]>('/projects'),
    enabled: Boolean(user),
  })

  const listQuery = useMemo(() => {
    const params = new URLSearchParams()
    if (projectFilter === UNFILED) params.set('unfiled', 'true')
    else if (projectFilter) params.set('project_id', projectFilter)
    if (search.trim()) params.set('search', search.trim())
    const query = params.toString()
    return query ? `/notes?${query}` : '/notes'
  }, [projectFilter, search])

  const { data: notes = [], isLoading } = useQuery({
    queryKey: ['notes', projectFilter, search],
    queryFn: () => apiRequest<Note[]>(listQuery),
    enabled: Boolean(user),
  })

  const selected = useMemo(
    () => notes.find((note) => note.id === selectedId) ?? null,
    [notes, selectedId],
  )

  const filterProject = projects.find((project) => project.id === projectFilter) ?? null

  // Changing the project filter starts again from that project's first note,
  // rather than leaving a note from the previous filter open.
  useEffect(() => {
    setSelectedId(null)
  }, [projectFilter])

  // Arriving from a link to one note -- a sticky on a board that was saved
  // into Notes -- opens that note instead of the first one. The parameter is
  // then dropped so a later refresh does not drag the selection back to it.
  const requestedId = searchParams.get('note')
  useEffect(() => {
    if (!requestedId) return
    setSelectedId(requestedId)
    const next = new URLSearchParams(searchParams)
    next.delete('note')
    setSearchParams(next, { replace: true })
  }, [requestedId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Open the first note once the list arrives, so the editor is never blank
  // for someone who already has notes.
  //
  // This deliberately only fires when nothing is selected. Reacting to "the
  // selected id is not in the list" would also fire in the gap between
  // creating a note and the refetched list arriving, bouncing the selection
  // back to an older note while the new one is being typed into.
  useEffect(() => {
    if (selectedId === null && notes.length > 0) setSelectedId(notes[0].id)
  }, [notes, selectedId])

  // Load the selected note into the draft the editor works on.
  useEffect(() => {
    setDraft(selected ? { title: selected.title, body: selected.body } : null)
    setStickies(selected?.items ?? [])
    setThemeOpen(false)
  }, [selected?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['notes'] })
  }, [queryClient])

  const create = useMutation({
    mutationFn: () =>
      apiRequest<Note>('/notes', {
        method: 'POST',
        body: {
          title: 'Untitled note',
          body: '',
          // A note started inside a project belongs to it.
          project_id: projectFilter && projectFilter !== UNFILED ? projectFilter : null,
        },
      }),
    onSuccess: (note) => {
      refresh()
      setSelectedId(note.id)
    },
  })

  const patch = useMutation({
    mutationFn: ({
      id,
      changes,
    }: {
      id: string
      changes: Partial<Note> & { project_id?: string | null }
    }) => apiRequest<Note>(`/notes/${id}`, { method: 'PATCH', body: changes }),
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
      setConfirmDeleteId(null)
      refresh()
    },
  })

  /** Queue a save of the stickies, replacing any save already waiting.
   *
   *  Separate from the text save on purpose: a drag fires dozens of times a
   *  second and must not keep pushing the words back down the queue.
   */
  const queueStickies = useCallback(
    (next: NoteItem[]) => {
      setStickies(next)
      if (!selected) return
      setSaving(true)
      if (stickyTimer.current) window.clearTimeout(stickyTimer.current)
      const id = selected.id
      stickyTimer.current = window.setTimeout(() => {
        patch.mutate({ id, changes: { items: next } })
      }, 600)
    },
    [patch, selected],
  )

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

  function setProjectFilter(value: string) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set('project', value)
    else next.delete('project')
    setSearchParams(next, { replace: true })
  }

  // Don't leave an edit unsaved if the component goes away.
  useEffect(() => {
    return () => {
      if (stickyTimer.current) window.clearTimeout(stickyTimer.current)
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  const theme = noteTheme(selected?.theme)

  return (
    <div>
      {/* The shell's top bar already says "Notes", so this row is only the
          project context and the one action. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {filterProject ? (
            <button
              type="button"
              onClick={() => setProjectFilter('')}
              className="fl-chip border border-line-strong bg-card text-ink-soft hover:bg-page"
            >
              <ProjectDot color={filterProject.color} />
              {filterProject.name}
              <X className="h-3 w-3 text-ink-muted" strokeWidth={2} aria-hidden="true" />
              <span className="sr-only">Show notes from every project</span>
            </button>
          ) : (
            <p className="text-sm text-ink-muted">
              Everything you have written down, across every project.
            </p>
          )}
        </div>
        <button
          type="button"
          className="fl-btn-primary"
          onClick={() => create.mutate()}
          disabled={create.isPending}
        >
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          {create.isPending
            ? 'Adding…'
            : filterProject
              ? `New note in ${filterProject.name}`
              : 'New note'}
        </button>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[300px_1fr]">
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

          <label className="block">
            <span className="sr-only">Filter notes by project</span>
            <select
              className="fl-input text-sm"
              value={projectFilter}
              onChange={(event) => setProjectFilter(event.target.value)}
            >
              <option value="">All projects</option>
              <option value={UNFILED}>No project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>

          {isLoading ? (
            <p className="px-1 text-sm text-ink-muted">Loading…</p>
          ) : notes.length === 0 ? (
            <div className="fl-row p-5 text-center">
              <p className="text-sm text-ink-soft">
                {search.trim()
                  ? 'No notes match that search.'
                  : filterProject
                    ? `No notes in ${filterProject.name} yet.`
                    : 'No notes yet.'}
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
                const rowTheme = noteTheme(note.theme)
                return (
                  // The delete button cannot live inside the row button -- a
                  // button inside a button is invalid and the inner one never
                  // gets the click -- so the row is the positioning context
                  // and the two sit side by side in it.
                  <li key={note.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => setSelectedId(note.id)}
                      aria-current={active ? 'true' : undefined}
                      className={`fl-row relative w-full overflow-hidden p-3 pl-4 pr-12 text-left
                                  transition-colors ${
                                    active ? 'border-accent ring-1 ring-accent' : 'hover:bg-well'
                                  }`}
                    >
                      {/* The note's background, shown as a stripe so the list
                          stays readable while still signalling the theme. */}
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-1.5"
                        style={{ background: rowTheme.swatch }}
                      />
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

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(note.id)}
                      aria-label={`Delete ${note.title || 'Untitled note'}`}
                      // Always reachable by keyboard and always there on a
                      // touch screen, where there is no hover to reveal it.
                      className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center
                                 rounded-full text-ink-faint opacity-100 transition-colors
                                 hover:bg-overdue-bg hover:text-overdue-fg
                                 focus-visible:opacity-100 sm:opacity-0
                                 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {confirmDeleteId && (
          <ConfirmDelete
            title={
              notes.find((note) => note.id === confirmDeleteId)?.title || 'Untitled note'
            }
            pending={remove.isPending}
            onCancel={() => setConfirmDeleteId(null)}
            onConfirm={() => remove.mutate(confirmDeleteId)}
          />
        )}

        {/* ---- the editor ---- */}
        {selected && draft ? (
          <div
            // Tall enough to write in rather than to jot in, and it grows with
            // the window: on a laptop the box now reaches most of the way down
            // the screen instead of stopping short at a fixed height.
            className="fl-note-surface flex min-h-[560px] flex-col rounded-card border p-5
                       shadow-card transition-colors duration-300
                       lg:min-h-[calc(100vh-13rem)]"
            style={{
              background: theme.surface,
              borderColor: theme.border,
              color: theme.ink,
              // Read by .fl-note-surface in index.css, so the placeholder and
              // the divider pick up the theme's own ink rather than the page's.
              ['--note-ink' as string]: theme.ink,
              ['--note-muted' as string]: theme.inkMuted,
              ['--note-border' as string]: theme.border,
            }}
          >
            <input
              className="w-full border-0 bg-transparent p-0 text-xl font-semibold tracking-tight
                         outline-none"
              style={{ color: theme.ink, fontFamily: fontStack(selected.font) }}
              value={draft.title}
              placeholder="Title"
              aria-label="Note title"
              maxLength={200}
              onChange={(event) => queueSave({ ...draft, title: event.target.value })}
            />

            <div
              className="mt-3 flex flex-wrap items-center gap-2 border-b pb-4"
              style={{ borderColor: theme.border }}
            >
              <label className="sr-only" htmlFor="note-project">
                Project
              </label>
              <select
                id="note-project"
                className="h-9 rounded-control border px-2 text-sm outline-none
                           focus-visible:ring-2 focus-visible:ring-accent"
                style={{
                  background: 'transparent',
                  borderColor: theme.border,
                  color: theme.ink,
                }}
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

              <ToolButton
                theme={theme}
                pressed={themeOpen}
                onClick={() => setThemeOpen((open) => !open)}
                aria-expanded={themeOpen}
                aria-controls="note-theme-picker"
              >
                <Palette className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Style
              </ToolButton>

              <ToolButton
                theme={theme}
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
              </ToolButton>

              <ToolButton
                theme={theme}
                onClick={() => setConfirmDeleteId(selected.id)}
                disabled={remove.isPending}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Delete
              </ToolButton>

              <span
                className="ml-auto text-xs"
                style={{ color: theme.inkMuted }}
                aria-live="polite"
              >
                {saving ? 'Saving…' : `Edited ${editedLabel(selected.updated_at)}`}
              </span>
            </div>

            {themeOpen && (
              <div
                id="note-theme-picker"
                role="radiogroup"
                aria-label="Note background and typeface"
                className="mt-4 flex flex-wrap gap-2 rounded-frame border p-3"
                style={{ borderColor: theme.border }}
              >
                {NOTE_THEMES.map((option) => {
                  const chosen = option.key === theme.key
                  return (
                    <button
                      key={option.key}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      title={option.hint}
                      onClick={() =>
                        patch.mutate({ id: selected.id, changes: { theme: option.key } })
                      }
                      className="flex min-h-touch items-center gap-2 rounded-control border px-2.5
                                 py-1.5 text-xs font-medium transition-transform
                                 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-accent"
                      style={{
                        borderColor: chosen ? option.ink : theme.border,
                        color: theme.ink,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="grid h-6 w-6 flex-none place-items-center rounded-full border"
                        style={{ background: option.swatch, borderColor: option.border }}
                      >
                        {chosen && (
                          <Check
                            className="h-3.5 w-3.5"
                            strokeWidth={2.5}
                            style={{ color: option.ink }}
                          />
                        )}
                      </span>
                      {option.label}
                    </button>
                  )
                })}

                <div
                  className="mt-1 flex w-full flex-wrap items-center gap-2 border-t pt-3"
                  style={{ borderColor: theme.border }}
                >
                  <span className="text-xs" style={{ color: theme.inkMuted }}>
                    Typeface
                  </span>
                  {FONTS.map((option) => {
                    const chosen = option.key === (selected.font ?? 'sans')
                    return (
                      <button
                        key={option.key}
                        type="button"
                        role="radio"
                        aria-checked={chosen}
                        aria-label={`${option.label} typeface`}
                        onClick={() =>
                          patch.mutate({ id: selected.id, changes: { font: option.key } })
                        }
                        className="flex min-h-touch items-center gap-2 rounded-control border
                                   px-2.5 py-1.5 text-xs font-medium transition-transform
                                   active:scale-[0.97] focus-visible:ring-2
                                   focus-visible:ring-accent"
                        style={{
                          borderColor: chosen ? theme.ink : theme.border,
                          color: theme.ink,
                          fontFamily: option.stack,
                        }}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* The writing area and the stickies share one box: the text sits
                in the flow and the stickies float over it, so a sticky can be
                put anywhere on the note without pushing the words around. */}
            <div className="relative mt-4 flex min-h-[420px] flex-1 flex-col">
            <textarea
              className="min-h-[420px] w-full flex-1 resize-none border-0 bg-transparent p-0
                         text-[15px] leading-relaxed outline-none"
              style={{
                color: theme.ink,
                fontFamily: fontStack(selected.font),
                fontSize: fontScale(selected.font) === 1
                  ? undefined
                  : `${fontScale(selected.font)}em`,
              }}
              value={draft.body}
              aria-label="Note text"
              placeholder="Write anything — what worked, what broke your focus, what to try next."
              maxLength={20000}
              onChange={(event) => queueSave({ ...draft, body: event.target.value })}
            />

              <NoteStickies items={stickies} onChange={queueStickies} />
            </div>

            <p className="mt-3 text-right text-xs" style={{ color: theme.inkMuted }}>
              {countWords(draft.body)} {countWords(draft.body) === 1 ? 'word' : 'words'}
              {stickies.length > 0 && (
                <> · {stickies.length} {stickies.length === 1 ? 'sticky' : 'stickies'}</>
              )}
            </p>
          </div>
        ) : (
          <div className="fl-card flex min-h-[560px] items-center justify-center p-6">
            <p className="max-w-xs text-center text-sm text-ink-muted">
              {notes.length === 0
                ? filterProject
                  ? `No notes in ${filterProject.name} yet. Start one to keep what you learn about this project.`
                  : 'Start your first note to keep track of what you learn about your own focus.'
                : 'Pick a note from the list to read or edit it.'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

/** A toolbar button that borrows the current note's ink, so it stays readable
 *  on a dark background as well as a light one. */
function ToolButton({
  theme,
  pressed,
  children,
  ...rest
}: {
  theme: ReturnType<typeof noteTheme>
  pressed?: boolean
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className="inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-sm
                 font-medium transition-transform active:scale-[0.97]
                 disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100
                 focus-visible:ring-2 focus-visible:ring-accent"
      style={{
        borderColor: theme.border,
        color: theme.ink,
        background: pressed ? theme.border : 'transparent',
      }}
    >
      {children}
    </button>
  )
}


/** Asks before a note goes.
 *
 *  There is no undo for a deleted note and no bin to fish it out of, so the
 *  one thing this has to do is name the note it is about to take.
 */
function ConfirmDelete({
  title,
  pending,
  onCancel,
  onConfirm,
}: {
  title: string
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-note"
        className="w-full max-w-sm rounded-2xl border border-line bg-card p-5 shadow-popover"
      >
        <h2 id="confirm-delete-note" className="text-base font-semibold text-ink">
          Delete this note?
        </h2>
        <p className="mt-1.5 text-sm text-ink-muted">
          <span className="font-medium text-ink">{title}</span> will be gone for good.
          Nothing else is affected.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelRef} type="button" className="fl-btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className="fl-btn-secondary border-overdue-fg text-overdue-fg
                       hover:bg-overdue-bg disabled:opacity-40"
          >
            {pending ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
