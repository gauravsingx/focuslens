/**
 * Pick where a sticky note should land in Notes.
 *
 * The sticky is appended to whichever note is chosen, after a blank line, so
 * it joins writing that is already there. "A new note" is the other option,
 * for a thought that does not belong under anything yet.
 */
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FilePlus2, X } from 'lucide-react'

import { apiRequest } from '@/lib/api'
import type { Note } from '@/lib/types'

const NEW_NOTE = '__new__'

export function SendToNoteDialog({
  preview,
  pending,
  onSend,
  onClose,
}: {
  /** The sticky's text, so it is clear what is about to be moved. */
  preview: string
  pending: boolean
  onSend: (noteId: string | null) => void
  onClose: () => void
}) {
  const [choice, setChoice] = useState<string>(NEW_NOTE)
  const closeRef = useRef<HTMLButtonElement>(null)

  const { data: notes = [], isLoading } = useQuery({
    queryKey: ['notes', '', ''],
    queryFn: () => apiRequest<Note[]>('/notes'),
  })

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-0
                 sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="send-to-note-title"
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl border
                   border-line bg-card shadow-popover sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 id="send-to-note-title" className="text-base font-semibold text-ink">
              Send to a note
            </h2>
            <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{preview}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-m-2 flex h-11 w-11 flex-none items-center justify-center rounded-full
                       text-ink-muted transition-colors hover:bg-page hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div role="radiogroup" aria-label="Where to send it" className="flex-1 overflow-y-auto p-2">
          <Choice
            checked={choice === NEW_NOTE}
            onSelect={() => setChoice(NEW_NOTE)}
            title="A new note"
            hint="Its first line becomes the title"
            icon
          />
          {isLoading ? (
            <p className="px-3 py-4 text-sm text-ink-muted">Loading your notes…</p>
          ) : notes.length === 0 ? (
            <p className="px-3 py-4 text-sm text-ink-muted">
              You have no notes yet, so this one will start the first.
            </p>
          ) : (
            notes.map((note) => (
              <Choice
                key={note.id}
                checked={choice === note.id}
                onSelect={() => setChoice(note.id)}
                title={note.title || 'Untitled note'}
                hint={note.project ? note.project.name : 'No project'}
              />
            ))
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
          <button type="button" className="fl-btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="fl-btn-primary"
            disabled={pending}
            onClick={() => onSend(choice === NEW_NOTE ? null : choice)}
          >
            {pending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Choice({
  checked,
  onSelect,
  title,
  hint,
  icon = false,
}: {
  checked: boolean
  onSelect: () => void
  title: string
  hint: string
  icon?: boolean
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex min-h-touch w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left
                  transition-colors ${
                    checked ? 'bg-accent-wash' : 'hover:bg-page'
                  }`}
    >
      <span
        aria-hidden="true"
        className={`h-4 w-4 flex-none rounded-full border-2 ${
          checked ? 'border-accent bg-accent' : 'border-line'
        }`}
      />
      {icon && (
        <FilePlus2 className="h-4 w-4 flex-none text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-ink">{title}</span>
        <span className="block truncate text-xs text-ink-muted">{hint}</span>
      </span>
    </button>
  )
}
