/** The bell in the top bar: what is coming up, and how to make it stop.
 *
 * This is deliberately *not* the focus timer. The timer is one session you
 * start; these are recurring nudges that run on their own. They used to share
 * a control, which made the bell look like a second Focus button.
 *
 * The countdown ticks locally but is anchored to the server's `due_at`, so it
 * is right after a reload and in a second tab rather than restarting.
 */
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  Bell,
  BellOff,
  Check,
  Footprints,
  Eye,
  GlassWater,
  Moon,
  Pause,
  Settings2,
  Sprout,
  Armchair,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { apiRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Reminder, RemindersState } from '@/lib/types'

/** Icons for the built-in reminders; anything custom gets the bell. */
const ICONS: Record<string, LucideIcon> = {
  water: GlassWater,
  stretch: Footprints,
  eyes: Eye,
  outside: Sprout,
  posture: Armchair,
}

export function reminderIcon(key: string): LucideIcon {
  return ICONS[key] ?? Bell
}

/** "10m", "2h 25m", "now" — short enough for a pill. */
export function formatDue(seconds: number): string {
  if (seconds <= 0) return 'now'
  const totalMinutes = Math.ceil(seconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

export function RemindersMenu() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  // Re-renders once a second so the countdown moves without refetching.
  const [, setTick] = useState(0)
  const wrapperRef = useRef<HTMLDivElement>(null)

  const { data } = useQuery({
    queryKey: ['reminders'],
    queryFn: () => apiRequest<RemindersState>('/reminders'),
    enabled: Boolean(user),
    // The countdown is computed from due_at, so this only needs to catch
    // changes made elsewhere.
    refetchInterval: 60_000,
  })

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  // Close on a click outside or on Escape, like any other menu.
  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['reminders'] })
  }

  const pause = useMutation({
    mutationFn: (minutes: number) =>
      apiRequest<RemindersState>('/reminders/pause', { method: 'POST', body: { minutes } }),
    onSuccess: refresh,
  })
  const doneForToday = useMutation({
    mutationFn: () => apiRequest<RemindersState>('/reminders/done-for-today', { method: 'POST' }),
    onSuccess: refresh,
  })
  const markDone = useMutation({
    mutationFn: (id: string) => apiRequest<Reminder>(`/reminders/${id}/done`, { method: 'POST' }),
    onSuccess: refresh,
  })

  if (!user || !data) return null

  const active = data.reminders.filter((reminder) => reminder.enabled)
  const paused = data.paused || !data.enabled

  /** Seconds left, recomputed from the server's instant on every tick. */
  const secondsUntil = (reminder: Reminder) =>
    Math.round((new Date(reminder.due_at).getTime() - Date.now()) / 1000)

  const next = active.length > 0 ? active[0] : null
  const NextIcon = next ? reminderIcon(next.key) : Bell

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={
          paused
            ? 'Break reminders, paused'
            : next
              ? `Break reminders — ${next.label} in ${formatDue(secondsUntil(next))}`
              : 'Break reminders'
        }
        className={`flex min-h-touch items-center gap-1.5 rounded-full border px-2.5 text-sm
                    transition-colors ${
                      open
                        ? 'border-accent bg-accent-wash text-accent'
                        : 'border-line bg-card text-ink-soft hover:bg-hover'
                    }`}
      >
        {paused ? (
          <BellOff className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
        )}
        {paused ? (
          <span className="hidden text-xs font-medium sm:inline">Paused</span>
        ) : next ? (
          <>
            <NextIcon className="h-4 w-4 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
            <span className="hidden font-mono text-xs sm:inline">
              {formatDue(secondsUntil(next))}
            </span>
          </>
        ) : null}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Break reminders"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-72 overflow-hidden
                     rounded-popover border border-line bg-card py-2 shadow-popover"
        >
          <p className="px-3 pb-1 pt-1 text-xs font-medium uppercase tracking-wide text-ink-faint">
            Next up
          </p>

          {active.length === 0 ? (
            <p className="px-3 py-2 text-sm text-ink-muted">
              No reminders are switched on.
            </p>
          ) : (
            <ul>
              {active.map((reminder) => {
                const Icon = reminderIcon(reminder.key)
                const seconds = secondsUntil(reminder)
                return (
                  <li key={reminder.id}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => markDone.mutate(reminder.id)}
                      title={`Mark "${reminder.label}" done and start its next cycle`}
                      className="group flex w-full min-h-touch items-center gap-3 px-3 text-left
                                 text-sm transition-colors hover:bg-hover"
                    >
                      <Icon
                        className="h-4 w-4 shrink-0 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate text-ink">{reminder.label}</span>
                      <span
                        className={`shrink-0 font-mono text-xs ${
                          seconds <= 0 ? 'font-semibold text-accent-text' : 'text-ink-faint'
                        }`}
                      >
                        {formatDue(seconds)}
                      </span>
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-ink-faint opacity-0
                                   transition-opacity group-hover:opacity-100"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          <hr className="my-2 border-line" />

          {paused ? (
            <MenuAction
              icon={Bell}
              label={data.enabled ? 'Resume reminders' : 'Reminders are switched off'}
              disabled={!data.enabled}
              onClick={() => pause.mutate(0)}
            />
          ) : (
            <>
              <MenuAction icon={Pause} label="Pause for 1 hour" onClick={() => pause.mutate(60)} />
              <MenuAction icon={Pause} label="Pause for 3 hours" onClick={() => pause.mutate(180)} />
              <MenuAction icon={Moon} label="Done for today" onClick={() => doneForToday.mutate()} />
            </>
          )}

          <Link
            to="/settings#reminders"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-touch items-center gap-3 px-3 text-sm text-ink-soft
                       transition-colors hover:bg-hover hover:text-ink"
          >
            <Settings2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Reminder settings…
          </Link>
        </div>
      )}
    </div>
  )
}

function MenuAction({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full min-h-touch items-center gap-3 px-3 text-left text-sm
                 text-ink-soft transition-colors hover:bg-hover hover:text-ink
                 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {label}
    </button>
  )
}
