/**
 * The "+ Add a task…" box.
 *
 * The line is parsed on the server, so this component only shows a live hint of
 * what the tokens mean and sends the raw text.
 */
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Plus } from 'lucide-react'

interface QuickAddProps {
  onAdd: (text: string) => Promise<void>
  pending: boolean
}

const HINTS = [
  { token: '#project', meaning: 'sets the project' },
  { token: '~45m', meaning: 'sets the estimate' },
  { token: '!today', meaning: 'sets the due date' },
]

export function QuickAdd({ onAdd, pending }: QuickAddProps) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || pending) return

    setError(null)
    try {
      await onAdd(trimmed)
      setText('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add that task.')
    }
  }

  return (
    <form onSubmit={handleSubmit} className="fl-card p-3">
      <div className="flex items-center gap-2">
        <Plus className="ml-1 h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Add a task…"
          aria-label="Add a task"
          className="min-h-touch flex-1 bg-transparent text-sm text-ink outline-none
                     placeholder:text-ink-muted"
        />
        <button type="submit" className="fl-btn-primary" disabled={pending || !text.trim()}>
          {pending ? 'Adding…' : 'Add'}
        </button>
      </div>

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
