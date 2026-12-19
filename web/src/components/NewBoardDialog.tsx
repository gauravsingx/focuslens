/** Name a board and pick what it starts as.
 *
 * Boards used to arrive called "Untitled board" on an empty canvas, which
 * meant every one of them had to be renamed later, from the canvas, where
 * renaming is least convenient. Asking once, here, costs a sentence.
 */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'

import { apiRequest } from '@/lib/api'
import { BOARD_TEMPLATES, DEFAULT_TEMPLATE } from '@/lib/boardTemplates'
import type { Board } from '@/lib/types'

export function NewBoardDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [templateKey, setTemplateKey] = useState(DEFAULT_TEMPLATE.key)
  const [error, setError] = useState<string | null>(null)
  const firstField = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    firstField.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const create = useMutation({
    mutationFn: () => {
      const template =
        BOARD_TEMPLATES.find((option) => option.key === templateKey) ?? DEFAULT_TEMPLATE
      return apiRequest<Board>('/boards', {
        method: 'POST',
        // An empty name is allowed: the server falls back rather than refusing,
        // so someone in a hurry still gets a board.
        body: { name: name.trim(), items: template.build() },
      })
    },
    onSuccess: (board) => {
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
      navigate(`/boards/${board.id}`)
    },
    onError: (caught) =>
      setError(caught instanceof Error ? caught.message : 'Could not create the board.'),
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    create.mutate()
  }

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
        aria-labelledby="new-board-title"
        className="w-full max-w-md rounded-popover border border-line bg-card p-5 shadow-popover"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="new-board-title" className="text-base font-semibold text-ink">
            New board
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-m-2 flex h-9 w-9 items-center justify-center rounded-control
                       text-ink-muted hover:bg-well"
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
              placeholder="Week of 5 January"
              maxLength={120}
            />
          </label>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="fl-label">Start from</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {BOARD_TEMPLATES.map((template) => {
                const chosen = template.key === templateKey
                return (
                  <label
                    key={template.key}
                    className={`flex min-h-touch cursor-pointer flex-col gap-0.5 rounded-control
                                border px-3 py-2.5 transition-colors ${
                                  chosen
                                    ? 'border-accent bg-accent-wash'
                                    : 'border-line hover:bg-well'
                                }`}
                  >
                    <input
                      type="radio"
                      name="board-template"
                      value={template.key}
                      checked={chosen}
                      onChange={() => setTemplateKey(template.key)}
                      className="sr-only"
                    />
                    <span
                      className={`text-sm font-semibold ${
                        chosen ? 'text-accent-text' : 'text-ink'
                      }`}
                    >
                      {template.label}
                    </span>
                    <span className="text-xs leading-snug text-ink-muted">{template.hint}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          {error && (
            <p role="alert" className="text-sm text-overdue-fg">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" className="fl-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="fl-btn-primary" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create board'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
