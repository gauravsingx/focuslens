/**
 * The focus timer: a side panel on desktop, a popover under the top bar on phones.
 *
 * It renders whatever the controller reports and sends actions back; it holds no
 * timing state of its own beyond the user's not-yet-started settings.
 */
import { useEffect, useRef, useState } from 'react'
import { Bell, BellOff, Check, Pause, Play, Plus, Square, Volume2, X } from 'lucide-react'

import { useTicker } from '@/hooks/useTicker'
import type { FocusSessionController } from '@/hooks/useFocusSession'
import { formatClock } from '@/lib/format'
import {
  notificationPermission,
  requestNotificationPermission,
} from '@/lib/notifications'
import { focusSound, SOUND_OPTIONS } from '@/lib/sounds'
import type { SessionMode, SoundKey, Task, User } from '@/lib/types'

const MODES: { key: SessionMode; label: string; hint: string }[] = [
  { key: 'pomodoro', label: 'Pomodoro', hint: 'Focus, then a break, on a cycle.' },
  { key: 'countdown', label: 'Countdown', hint: 'One timed block, no breaks.' },
  { key: 'flow', label: 'Flow', hint: 'Counts up, with no end.' },
]

const POMODOROS_PER_CYCLE = 4

interface TimerPanelProps {
  controller: FocusSessionController
  user: User
  pendingTask: Task | null
  open: boolean
  onClose: () => void
  notifyOnEnd: boolean
  onNotifyChange: (value: boolean) => void
}

export function TimerPanel({
  controller,
  user,
  pendingTask,
  open,
  onClose,
  notifyOnEnd,
  onNotifyChange,
}: TimerPanelProps) {
  const { session, isLive, readRemaining, readElapsed } = controller

  const [mode, setMode] = useState<SessionMode>('pomodoro')
  const [focusMinutes, setFocusMinutes] = useState(user.default_focus_minutes)
  const [breakMinutes, setBreakMinutes] = useState(user.default_break_minutes)
  const [longBreakMinutes, setLongBreakMinutes] = useState(user.default_long_break_minutes)
  const [sound, setSound] = useState<SoundKey>(user.default_sound)
  const [volume, setVolume] = useState(0.5)
  const [soundBlocked, setSoundBlocked] = useState(false)
  const panelRef = useRef<HTMLElement | null>(null)

  useTicker(session?.status === 'active')

  useEffect(() => {
    focusSound.setVolume(volume)
  }, [volume])

  // Esc closes the panel, as a popover should.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Clicking away closes it too. On a phone the scrim below catches this, but
  // on a desktop the panel floats over a live page with nothing behind it, so
  // the only way out used to be Esc or the X.
  //
  // The pill that opens the panel is excluded: it toggles, and without this
  // the same click would close the panel here and reopen it there.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      if (panelRef.current?.contains(target as Node)) return
      if (target?.closest('[data-timer-toggle]')) return
      onClose()
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open, onClose])

  if (!open) return null

  const remaining = readRemaining()
  const elapsed = readElapsed()
  const paused = session?.status === 'paused'
  const activeSound: SoundKey = isLive && session ? session.sound : sound

  async function handleSoundPick(next: SoundKey) {
    setSound(next)
    if (isLive && session) {
      controller.changeSound.mutate(next)
      return
    }
    const ok = await focusSound.play(next)
    setSoundBlocked(!ok && next !== 'off')
  }

  async function handleNotifyToggle(next: boolean) {
    if (!next) {
      onNotifyChange(false)
      return
    }
    onNotifyChange(await requestNotificationPermission())
  }

  const title = isLive
    ? `Focusing: ${session?.task_title ?? 'No task'}`
    : pendingTask
      ? `Ready: ${pendingTask.title}`
      : 'Start a focus session'

  const subtitle = isLive
    ? session?.mode === 'flow'
      ? `${formatClock(elapsed)} elapsed · flow`
      : `${formatClock(remaining ?? 0)} left · session ${session?.session_index} of ${POMODOROS_PER_CYCLE}`
    : mode === 'flow'
      ? 'Counts up until you finish it.'
      : `${focusMinutes} min of focus.`

  const permission = notificationPermission()

  return (
    <>
      {/* Phone: a tap-away backdrop under the popover. */}
      <button
        type="button"
        aria-label="Close the focus timer"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-scrim/50 lg:hidden"
      />

      <section
        ref={panelRef}
        role="dialog"
        aria-label="Focus timer"
        className="fixed inset-x-3 top-16 z-50 animate-fade-in rounded-popover border border-line
                   bg-card p-5 shadow-popover
                   lg:inset-auto lg:right-6 lg:top-20 lg:w-[22rem] lg:shadow-popover"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-ink">{title}</h2>
            <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="fl-btn-ghost -mr-2 -mt-2 min-w-touch px-2"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {isLive && session ? (
          <>
            <p className="mt-4 text-center text-4xl font-semibold tabular-nums tracking-tight text-ink">
              {session.mode === 'flow' ? formatClock(elapsed) : formatClock(remaining ?? 0)}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="fl-btn-primary"
                disabled={controller.pause.isPending || controller.resume.isPending}
                onClick={() =>
                  paused ? controller.resume.mutate() : controller.pause.mutate()
                }
              >
                {paused ? (
                  <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Pause className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                {paused ? 'Resume' : 'Pause'}
              </button>

              <button
                type="button"
                className="fl-btn-secondary"
                disabled={session.mode === 'flow' || controller.extend.isPending}
                onClick={() => controller.extend.mutate(5)}
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />5 min
              </button>

              <button
                type="button"
                className="fl-btn-secondary"
                disabled={controller.finish.isPending}
                onClick={() => controller.finish.mutate()}
              >
                <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Finish
              </button>

              <button
                type="button"
                className="fl-btn-secondary text-overdue-fg"
                disabled={controller.stop.isPending}
                onClick={() => controller.stop.mutate()}
              >
                <Square className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Stop
              </button>
            </div>
          </>
        ) : (
          <>
            <div
              role="radiogroup"
              aria-label="Timer mode"
              className="mt-4 flex gap-1 rounded-control bg-page p-1"
            >
              {MODES.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={mode === option.key}
                  title={option.hint}
                  onClick={() => setMode(option.key)}
                  className={`fl-btn flex-1 px-2 text-sm ${
                    mode === option.key
                      ? 'bg-card text-ink shadow-sm'
                      : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {mode !== 'flow' && (
              <>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <NumberField
                    label="Focus (min)"
                    value={focusMinutes}
                    min={1}
                    max={180}
                    onChange={setFocusMinutes}
                  />
                  <NumberField
                    label="Break"
                    value={breakMinutes}
                    min={1}
                    max={60}
                    onChange={setBreakMinutes}
                  />
                  <NumberField
                    label="Long break"
                    value={longBreakMinutes}
                    min={1}
                    max={120}
                    onChange={setLongBreakMinutes}
                  />
                </div>
                {mode === 'pomodoro' && (
                  <p className="mt-2 text-xs text-ink-muted">
                    A long break comes after every {POMODOROS_PER_CYCLE} focus sessions.
                  </p>
                )}
              </>
            )}

            <button
              type="button"
              className="fl-btn-primary mt-4 w-full"
              disabled={controller.start.isPending}
              onClick={() =>
                controller.start.mutate({
                  task: pendingTask,
                  mode,
                  plannedMinutes: focusMinutes,
                  sound,
                })
              }
            >
              <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              {controller.start.isPending ? 'Starting…' : 'Start focusing'}
            </button>

            {controller.start.isError && (
              <p role="alert" className="mt-2 text-xs text-overdue-fg">
                {controller.start.error instanceof Error
                  ? controller.start.error.message
                  : 'Could not start the session.'}
              </p>
            )}
          </>
        )}

        <div className="mt-5 border-t border-line pt-4">
          <h3 className="fl-label">Sound while you focus</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SOUND_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={activeSound === option.key}
                onClick={() => void handleSoundPick(option.key)}
                className={`fl-chip min-h-[36px] border transition-colors ${
                  activeSound === option.key
                    ? 'border-accent bg-accent-wash text-accent'
                    : 'border-line-strong bg-card text-ink-soft hover:bg-page'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <label className="mt-3 flex items-center gap-2.5">
            <Volume2 className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only">Volume</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volume * 100)}
              onChange={(event) => setVolume(Number(event.target.value) / 100)}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line-strong
                         accent-accent"
            />
          </label>

          {soundBlocked && (
            <p className="mt-2 text-xs text-ink-muted">
              Your browser blocked audio until you interact with the page. Pick a sound again.
            </p>
          )}
        </div>

        <div className="mt-4 border-t border-line pt-4">
          <label className="flex min-h-touch items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm text-ink-soft">
              {notifyOnEnd ? (
                <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <BellOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              Notify me when it ends
            </span>
            <input
              type="checkbox"
              checked={notifyOnEnd}
              disabled={permission === 'unsupported' || permission === 'denied'}
              onChange={(event) => void handleNotifyToggle(event.target.checked)}
              className="h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-line-strong
                         transition-colors checked:bg-accent disabled:opacity-50
                         before:block before:h-4 before:w-4 before:translate-x-0.5 before:translate-y-0.5
                         before:rounded-full before:bg-white before:transition-transform
                         checked:before:translate-x-[1.125rem]"
            />
          </label>
          {permission === 'denied' && (
            <p className="text-xs text-ink-muted">
              Notifications are blocked for this site in your browser settings.
            </p>
          )}
        </div>
      </section>
    </>
  )
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-ink-muted">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)))
        }}
        className="fl-input px-2 text-center tabular-nums"
      />
    </label>
  )
}
