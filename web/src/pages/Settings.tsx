/** Settings: profile, timer defaults, data export, and account deletion. */
import { AppearanceSettings } from '@/components/AppearanceSettings'
import { ReminderSettings } from '@/components/ReminderSettings'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Download, TriangleAlert } from 'lucide-react'

import { apiRequest, apiUrl, getToken } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { SOUND_OPTIONS } from '@/lib/sounds'
import type { SoundKey, User } from '@/lib/types'

/** Timezones the browser knows about, so the list is never stale. */
function timezoneOptions(): string[] {
  const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] })
    .supportedValuesOf
  try {
    return supported ? supported('timeZone') : ['UTC']
  } catch {
    return ['UTC']
  }
}

export default function Settings() {
  const { user, refresh, logout } = useAuth()
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const [form, setForm] = useState({
    name: user?.name ?? '',
    timezone: user?.timezone ?? 'UTC',
    default_focus_minutes: user?.default_focus_minutes ?? 25,
    default_break_minutes: user?.default_break_minutes ?? 5,
    default_long_break_minutes: user?.default_long_break_minutes ?? 15,
    default_sound: (user?.default_sound ?? 'off') as SoundKey,
  })

  const save = useMutation({
    mutationFn: (body: typeof form) =>
      apiRequest<User>('/auth/me', { method: 'PATCH', body }),
    onSuccess: async () => {
      setError(null)
      setSaved(true)
      await refresh()
      window.setTimeout(() => setSaved(false), 2500)
    },
    onError: (caught) =>
      setError(caught instanceof Error ? caught.message : 'Could not save your settings.'),
  })

  const deleteAccount = useMutation({
    mutationFn: () => apiRequest('/auth/me', { method: 'DELETE' }),
    onSuccess: () => logout(),
    onError: (caught) =>
      setError(caught instanceof Error ? caught.message : 'Could not delete the account.'),
  })

  /** The export needs the bearer token, so it is fetched then saved as a blob. */
  async function downloadCsv() {
    const response = await fetch(apiUrl('/export.csv'), {
      headers: { Authorization: `Bearer ${getToken() ?? ''}` },
    })
    if (!response.ok) {
      setError('Could not export your data.')
      return
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'focuslens-export.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    save.mutate(form)
  }

  if (!user) return null

  return (
    <div className="flex flex-col gap-5">
      <AppearanceSettings />

      <ReminderSettings />

      <form onSubmit={handleSubmit} className="fl-card flex flex-col gap-4 p-5">
        <h2 className="text-sm font-semibold text-ink">Profile</h2>

        <label className="flex flex-col gap-1.5">
          <span className="fl-label">Name</span>
          <input
            className="fl-input"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            required
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="fl-label">Timezone</span>
          <select
            className="fl-input"
            value={form.timezone}
            onChange={(event) => setForm({ ...form, timezone: event.target.value })}
          >
            {timezoneOptions().map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
          <span className="text-xs text-ink-muted">
            Used for your day boundaries and the best-hours chart.
          </span>
        </label>

        <h2 className="mt-2 text-sm font-semibold text-ink">Timer defaults</h2>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['default_focus_minutes', 'Focus (min)', 1, 180],
              ['default_break_minutes', 'Break', 1, 60],
              ['default_long_break_minutes', 'Long break', 1, 120],
            ] as const
          ).map(([key, label, min, max]) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-xs text-ink-muted">{label}</span>
              <input
                type="number"
                min={min}
                max={max}
                className="fl-input px-2 text-center tabular-nums"
                value={form[key]}
                onChange={(event) =>
                  setForm({
                    ...form,
                    [key]: Math.min(max, Math.max(min, Number(event.target.value) || min)),
                  })
                }
              />
            </label>
          ))}
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="fl-label">Default sound</span>
          <select
            className="fl-input"
            value={form.default_sound}
            onChange={(event) =>
              setForm({ ...form, default_sound: event.target.value as SoundKey })
            }
          >
            {SOUND_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        {error && (
          <p role="alert" className="text-sm text-overdue-fg">
            {error}
          </p>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" className="fl-btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save settings'}
          </button>
          {saved && <span className="text-sm text-done-fg">Saved.</span>}
        </div>
      </form>

      <section className="fl-card p-5">
        <h2 className="text-sm font-semibold text-ink">Your data</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Every session, task and check-in, as one CSV file.
        </p>
        <button type="button" onClick={() => void downloadCsv()} className="fl-btn-secondary mt-3">
          <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Export all data (CSV)
        </button>
      </section>

      <section className="fl-card border-overdue-fg/20 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-overdue-fg">
          <TriangleAlert className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Delete account
        </h2>
        <p className="mt-1 text-sm text-ink-soft">
          This removes your account and every task, session and check-in. It cannot be undone.
        </p>

        {user.is_demo ? (
          <p className="mt-3 text-sm text-ink-muted">
            The shared demo account cannot be deleted.
          </p>
        ) : confirmDelete ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="fl-btn bg-overdue-fg text-white hover:opacity-90"
              disabled={deleteAccount.isPending}
              onClick={() => deleteAccount.mutate()}
            >
              {deleteAccount.isPending ? 'Deleting…' : 'Yes, delete everything'}
            </button>
            <button
              type="button"
              className="fl-btn-secondary"
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="fl-btn-secondary mt-3 text-overdue-fg"
            onClick={() => setConfirmDelete(true)}
          >
            Delete my account
          </button>
        )}
      </section>
    </div>
  )
}
