/** The list of boards. Opening one goes to the canvas. */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Frame, Plus, Trash2 } from 'lucide-react'

import { EmptyState, ErrorState, LoadingRows } from '@/components/AppShell'
import { apiRequest } from '@/lib/api'
import type { Board, BoardSummary } from '@/lib/types'

function editedLabel(iso: string): string {
  const when = new Date(iso)
  const sameDay = when.toDateString() === new Date().toDateString()
  return sameDay
    ? `Edited ${when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    : `Edited ${when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

export default function Boards() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState<string | null>(null)

  const boardsQuery = useQuery({
    queryKey: ['boards'],
    queryFn: () => apiRequest<BoardSummary[]>('/boards'),
  })

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['boards'] })
  }

  const create = useMutation({
    mutationFn: () =>
      apiRequest<Board>('/boards', { method: 'POST', body: { name: 'Untitled board' } }),
    onSuccess: (board) => {
      refresh()
      navigate(`/boards/${board.id}`)
    },
  })

  const remove = useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/boards/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirming(null)
      refresh()
    },
  })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">
          A canvas for the thinking that will not fit in a list.
        </p>
        <button
          type="button"
          className="fl-btn-primary"
          onClick={() => create.mutate()}
          disabled={create.isPending}
        >
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          {create.isPending ? 'Creating…' : 'New board'}
        </button>
      </div>

      {boardsQuery.isLoading ? (
        <LoadingRows rows={3} />
      ) : boardsQuery.isError ? (
        <ErrorState
          message={
            boardsQuery.error instanceof Error
              ? boardsQuery.error.message
              : 'Could not load your boards.'
          }
          onRetry={() => void boardsQuery.refetch()}
        />
      ) : (boardsQuery.data ?? []).length === 0 ? (
        <EmptyState message="No boards yet. Start one to sketch a plan, a moodboard or a week." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {boardsQuery.data!.map((board) => (
            <li key={board.id} className="group relative">
              <Link
                to={`/boards/${board.id}`}
                className="fl-row flex h-full flex-col gap-3 p-4 transition-transform
                           hover:-translate-y-0.5"
              >
                <span
                  aria-hidden="true"
                  className="flex h-24 items-center justify-center rounded-control bg-well"
                >
                  <Frame className="h-7 w-7 text-ink-faint" strokeWidth={1.25} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">
                    {board.name}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    {board.item_count} {board.item_count === 1 ? 'item' : 'items'} ·{' '}
                    {editedLabel(board.updated_at)}
                  </span>
                </span>
              </Link>

              <button
                type="button"
                onClick={() => setConfirming(board.id)}
                aria-label={`Delete ${board.name}`}
                className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center
                           rounded-control bg-card/90 text-ink-muted opacity-0
                           transition-opacity hover:text-overdue-fg focus-visible:opacity-100
                           group-hover:opacity-100"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>

              {confirming === board.id && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2
                                rounded-frame border border-line bg-card/95 p-4 text-center">
                  <p className="text-sm text-ink">Delete “{board.name}”?</p>
                  <p className="text-xs text-ink-muted">
                    Everything on the canvas goes with it.
                  </p>
                  <div className="mt-1 flex gap-2">
                    <button
                      type="button"
                      className="fl-btn-secondary h-9 min-h-0 px-3 text-sm text-overdue-fg"
                      onClick={() => remove.mutate(board.id)}
                      disabled={remove.isPending}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="fl-btn-secondary h-9 min-h-0 px-3 text-sm"
                      onClick={() => setConfirming(null)}
                    >
                      Keep
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
