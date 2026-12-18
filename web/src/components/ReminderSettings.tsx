/** Break reminders, in Settings: the master switch, each nudge, and a way to
 *  add one of your own.
 *
 * Expanding a row reveals its interval rather than showing five number boxes
 * at once, so the list stays readable at a glance and still adjustable.
 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'

import { formatDue, reminderIcon } from '@/components/RemindersMenu'
import { apiRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Reminder, RemindersState } from '@/lib/types'

function describe(reminder: Reminder): string {
  const every = `Every ${reminder.every_minutes} min`
  if (reminder.break_seconds === 0) return every
  const rest =
    reminder.break_seconds < 60
      ? `${reminder.break_seconds} sec break`
      : `${Math.round(reminder.break_seconds / 60)} min break`
  return `${every} · ${rest}`
}

export function ReminderSettings() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ label: '', every_minutes: 60 })
  const [error, setError] = useState<string | null>(null)

  const { data } = useQuery({
    queryKey: ['reminders'],
    queryFn: () => apiRequest<RemindersState>('/reminders'),
    enabled: Boolean(user),
  })

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['reminders'] })
  }

  const patch = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Partial<Reminder> }) =>
      apiRequest<Reminder>(`/reminders/${id}`, { method: 'PATCH', body: changes }),
    onSuccess: refresh,
  })
  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) =>
      apiRequest<RemindersState>('/reminders/settings', { method: 'PUT', body: { enabled } }),
    onSuccess: refresh,
  })
  const pause = useMutation({
    mutationFn: (minutes: number) =>
      apiRequest<RemindersState>('/reminders/pause', { method: 'POST', body: { minutes } }),
    onSuccess: refresh,
  })
  const create = useMutation({
    mutationFn: (body: { label: string; every_minutes: number }) =>
      apiRequest<Reminder>('/reminders', { method: 'POST', body }),
    onSuccess: () => {
      refresh()
      setAdding(false)
      setDraft({ label: '', every_minutes: 60 })
      setError(null)
    },
    onError: (caught) =>
      setError(caught instanceof Error ? caught.message : 'Could not add that reminder.'),
  })
  const remove = useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/reminders/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  })

  if (!data) return null

  const pausedUntil = data.paused_until ? new Date(data.paused_until) : null

  return (
    <section id="reminders" className="fl-card p-5" aria-labelledby="reminders-heading">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="reminders-heading" className="text-sm font-semibold text-ink">
            Break reminders
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Recurring nudges to step away. Separate from the focus timer, which is one
            session you start yourself.
          </p>
        </div>
        <Switch
          checked={data.enabled}
          onChange={(value) => setEnabled.mutate(value)}
          label="Break reminders"
        />
      </div>

      {data.enabled && data.paused && pausedUntil && (
        <p className="mt-3 text-sm text-ink-soft">
          Paused until{' '}
          {pausedUntil.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}.{' '}
          <button
            type="button"
            onClick={() => pause.mutate(0)}
            className="font-semibold text-accent-text hover:underline"
          >
            Resume
          </button>
        </p>
      )}

      <ul className={`mt-4 flex flex-col ${data.enabled ? '' : 'opacity-50'}`}>
        {[...data.reminders]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((reminder) => {
            const Icon = reminderIcon(reminder.key)
            const open = expanded === reminder.id
            const custom = reminder.key.startsWith('custom-')
            return (
              <li key={reminder.id} className="border-b border-line last:border-b-0">
                <div className="flex items-center gap-3 py-3">
                  <Icon
                    className="h-4 w-4 shrink-0 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-medium ${
                        reminder.enabled ? 'text-ink' : 'text-ink-muted'
                      }`}
                    >
                      {reminder.label}
                    </p>
                    <p className="truncate text-xs text-ink-muted">
                      {describe(reminder)}
                      {reminder.enabled && data.enabled && !data.paused && (
                        <> · next in {formatDue(reminder.due_in_seconds)}</>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExpanded(open ? null : reminder.id)}
                    aria-expanded={open}
                    aria-label={`${open ? 'Hide' : 'Show'} settings for ${reminder.label}`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control
                               text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>

                  <Switch
                    checked={reminder.enabled}
                    disabled={!data.enabled}
                    onChange={(value) =>
                      patch.mutate({ id: reminder.id, changes: { enabled: value } })
                    }
                    label={reminder.label}
                  />
                </div>

                {open && (
                  <div className="flex flex-wrap items-end gap-3 pb-4 pl-7">
                    <label className="flex flex-col gap-1">
                      <span className="fl-label">Every</span>
                      <span className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          defaultValue={reminder.every_minutes}
                          aria-label={`Minutes between ${reminder.label} reminders`}
                          onBlur={(event) => {
                            const minutes = Number(event.target.value)
                            if (minutes >= 1 && minutes <= 1440 && minutes !== reminder.every_minutes) {
                              patch.mutate({
                                id: reminder.id,
                                changes: { every_minutes: minutes },
                              })
                            }
                          }}
                          className="fl-input h-9 min-h-0 w-24 py-0 text-sm"
                        />
                        <span className="text-sm text-ink-muted">minutes</span>
                      </span>
                    </label>

                    {custom && (
                      <button
                        type="button"
                        onClick={() => remove.mutate(reminder.id)}
                        className="fl-btn-secondary h-9 min-h-0 px-3 text-sm text-overdue-fg"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        Remove
                      </button>
                    )}

                    <p className="w-full text-xs text-ink-muted">
                      Changing the interval starts the next one from now.
                    </p>
                  </div>
                )}
              </li>
            )
          })}
      </ul>

      {adding ? (
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (draft.label.trim()) create.mutate(draft)
          }}
        >
          <label className="flex min-w-[180px] flex-1 flex-col gap-1">
            <span className="fl-label">Remind me to</span>
            <input
              autoFocus
              value={draft.label}
              maxLength={60}
              placeholder="Refill the kettle"
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
              className="fl-input h-9 min-h-0 py-0 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="fl-label">Every (min)</span>
            <input
              type="number"
              min={1}
              max={1440}
              value={draft.every_minutes}
              onChange={(event) =>
                setDraft({ ...draft, every_minutes: Number(event.target.value) })
              }
              className="fl-input h-9 min-h-0 w-24 py-0 text-sm"
            />
          </label>
          <button
            type="submit"
            className="fl-btn-primary h-9 min-h-0 px-4 text-sm"
            disabled={!draft.label.trim() || create.isPending}
          >
            {create.isPending ? 'Adding…' : 'Add'}
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false)
              setError(null)
            }}
            className="fl-btn-secondary h-9 min-h-0 px-3 text-sm"
          >
            Cancel
          </button>
          {error && (
            <p role="alert" className="w-full text-xs text-overdue-fg">
              {error}
            </p>
          )}
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-4 flex min-h-touch items-center gap-2 text-sm font-medium
                     text-accent-text transition-colors hover:underline"
        >
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          Add a reminder
        </button>
      )}
    </section>
  )
}

/** A labelled on/off switch. A real checkbox underneath, so it is reachable
 *  by keyboard and announced correctly, with the track drawn over it. */
function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <label
      className={`relative inline-flex h-touch shrink-0 items-center ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      }`}
    >
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="sr-only">{label}</span>
      <span
        aria-hidden="true"
        className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors
                    peer-focus-visible:ring-2 peer-focus-visible:ring-accent
                    peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card ${
                      checked ? 'bg-accent' : 'bg-line-strong'
                    }`}
      >
        <span
          className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </label>
  )
}
