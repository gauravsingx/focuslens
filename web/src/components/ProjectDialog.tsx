/** Create, rename, recolour or delete a project.
 *
 * The colours are the same validated set the API assigns automatically, so a
 * hand-picked project sits beside a generated one without clashing.
 */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2, X } from 'lucide-react'

import { apiRequest, ApiError } from '@/lib/api'
import type { Project } from '@/lib/types'

/** Matches PROJECT_PALETTE on the server; checked for colourblind separation. */
export const PROJECT_COLORS = [
  { hex: '#257DE0', name: 'Blue' },
  { hex: '#F47230', name: 'Orange' },
  { hex: '#00B894', name: 'Aqua' },
  { hex: '#F2A600', name: 'Yellow' },
  { hex: '#EE7FAC', name: 'Magenta' },
  { hex: '#008A17', name: 'Green' },
]

interface ProjectDialogProps {
  /** The project being edited, or null to create a new one. */
  project: Project | null
  onClose: () => void
}

export function ProjectDialog({ project, onClose }: ProjectDialogProps) {
  const editing = project !== null
  const queryClient = useQueryClient()
  const [name, setName] = useState(project?.name ?? '')
  const [color, setColor] = useState(project?.color ?? PROJECT_COLORS[0].hex)
  const [error, setError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const firstField = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    firstField.current?.focus()
  }, [])

  // Escape closes the dialog, as a dialog should.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['projects'] })
    // Tasks, Today and Notes all show project names and colours.
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })
    void queryClient.invalidateQueries({ queryKey: ['today'] })
    void queryClient.invalidateQueries({ queryKey: ['notes'] })
  }

  const save = useMutation({
    mutationFn: () =>
      editing
        ? apiRequest<Project>(`/projects/${project.id}`, {
            method: 'PATCH',
            body: { name: name.trim(), color },
          })
        : apiRequest<Project>('/projects', {
            method: 'POST',
            body: { name: name.trim(), color },
          }),
    onSuccess: () => {
      refresh()
      onClose()
    },
    onError: (caught: unknown) => {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'That did not save.',
      )
    },
  })

  const remove = useMutation({
    mutationFn: () => apiRequest<void>(`/projects/${project?.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh()
      onClose()
    },
    onError: (caught: unknown) => {
      setError(caught instanceof Error ? caught.message : 'That could not be deleted.')
    },
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    if (!name.trim()) {
      setError('Give the project a name.')
      return
    }
    save.mutate()
  }

  const busy = save.isPending || remove.isPending

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-dialog-title"
        className="w-full max-w-sm rounded-popover border border-line bg-card p-5 shadow-popover"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="project-dialog-title" className="text-base font-semibold text-ink">
            {editing ? 'Edit project' : 'New project'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-m-2 flex h-9 w-9 items-center justify-center rounded-control text-ink-muted hover:bg-well"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="fl-label">Name</span>
            <input
              ref={firstField}
              className="fl-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              placeholder="Research"
            />
          </label>

          <fieldset className="flex flex-col gap-2">
            <legend className="fl-label">Colour</legend>
            <div className="flex flex-wrap gap-2">
              {PROJECT_COLORS.map((option) => {
                const chosen = option.hex.toLowerCase() === color.toLowerCase()
                return (
                  <button
                    key={option.hex}
                    type="button"
                    onClick={() => setColor(option.hex)}
                    aria-label={option.name}
                    aria-pressed={chosen}
                    className={`flex h-touch w-touch items-center justify-center rounded-full transition-colors ${
                      chosen ? 'bg-well' : 'hover:bg-well'
                    }`}
                  >
                    <span
                      className={`block h-6 w-6 rounded-full ${
                        chosen ? 'ring-2 ring-ink ring-offset-2 ring-offset-card' : ''
                      }`}
                      style={{ backgroundColor: option.hex }}
                    />
                  </button>
                )
              })}
            </div>
          </fieldset>

          {error && (
            <p role="alert" className="rounded-control bg-overdue-bg px-3 py-2 text-sm text-overdue-fg">
              {error}
            </p>
          )}

          {confirmingDelete ? (
            <div className="rounded-control bg-overdue-bg p-3">
              <p className="text-sm text-overdue-fg">
                Delete “{project?.name}”? Its tasks and notes are kept, but they lose the
                project label.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="fl-btn flex-1 bg-overdue-fg text-white"
                  onClick={() => remove.mutate()}
                  disabled={busy}
                >
                  {remove.isPending ? 'Deleting…' : 'Delete'}
                </button>
                <button
                  type="button"
                  className="fl-btn-secondary flex-1"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={busy}
                >
                  Keep it
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button type="submit" className="fl-btn-primary flex-1" disabled={busy}>
                {save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Create project'}
              </button>
              {editing && (
                <button
                  type="button"
                  aria-label="Delete this project"
                  className="fl-btn-secondary w-touch px-0 text-overdue-fg"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={busy}
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
