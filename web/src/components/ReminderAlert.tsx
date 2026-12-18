/** The card that appears when a break reminder comes due.
 *
 * It rings until it is answered rather than disappearing on its own: the
 * whole point of the reminder is that you were absorbed in something, so a
 * toast that fades after five seconds is a toast you will never see.
 *
 * The chime is a separate audio element from the focus bed, so a reminder
 * does not interrupt or cancel the sound you are working to.
 */
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'

import { reminderIcon } from '@/components/RemindersMenu'
import { apiRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Reminder, RemindersState } from '@/lib/types'

const CHIME_SRC = '/sounds/break-chime.wav'
/** How often the countdown and the due check tick. */
const TICK_MS = 1000
const SNOOZE_MINUTES = 10

/** What each built-in reminder actually asks you to do. A reminder that only
 *  says "Drink water" is a label; this is the instruction. */
const ADVICE: Record<string, string> = {
  water: 'Grab a full glass of water and drink it now. Refill your bottle while you are up.',
  stretch: 'Stand up and walk about for a few minutes. Roll your shoulders and your neck.',
  eyes: 'Look at something about twenty feet away for twenty seconds. Blink properly.',
  outside: 'Step outside if you can. Daylight and a change of view, even briefly.',
  posture: 'Sit back in the chair, feet flat, screen at eye level. Unclench your jaw.',
}

const DONE_LABEL: Record<string, string> = {
  water: 'I drank a glass',
  stretch: 'I stretched',
  eyes: 'I looked away',
  outside: 'I went outside',
  posture: 'I sat up',
}

function formatRinging(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

export function ReminderAlert() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [ringingFor, setRingingFor] = useState(0)
  /** Reminders put off until later in this page's life, so a skipped one does
   *  not immediately re-open while its server cycle is still overdue. */
  const silenced = useRef<Map<string, number>>(new Map())
  const [active, setActive] = useState<Reminder | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const { data } = useQuery({
    queryKey: ['reminders'],
    queryFn: () => apiRequest<RemindersState>('/reminders'),
    enabled: Boolean(user),
    refetchInterval: 60_000,
  })

  // Decide once a second whether something is due.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (active) {
        setRingingFor((seconds) => seconds + 1)
        return
      }
      if (!data || !data.enabled || data.paused) return

      const now = Date.now()
      const due = data.reminders.find((reminder) => {
        if (!reminder.enabled) return false
        const quietUntil = silenced.current.get(reminder.id)
        if (quietUntil && quietUntil > now) return false
        return new Date(reminder.due_at).getTime() <= now
      })
      if (due) {
        setActive(due)
        setRingingFor(0)
      }
    }, TICK_MS)
    return () => window.clearInterval(id)
  }, [data, active])

  // Ring while the card is up.
  useEffect(() => {
    if (!active) {
      audioRef.current?.pause()
      return
    }
    if (!audioRef.current) {
      const audio = new Audio(CHIME_SRC)
      audio.loop = true
      audio.volume = 0.45
      audioRef.current = audio
    }
    // A browser may refuse to play before the page has been interacted with.
    // That is a reason for the card to be silent, not for it not to appear.
    void audioRef.current.play().catch(() => undefined)
    return () => audioRef.current?.pause()
  }, [active])

  useEffect(() => {
    return () => {
      audioRef.current?.pause()
      audioRef.current = null
    }
  }, [])

  const markDone = useMutation({
    mutationFn: (id: string) => apiRequest<Reminder>(`/reminders/${id}/done`, { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['reminders'] }),
  })

  function dismiss() {
    setActive(null)
    setRingingFor(0)
  }

  function onDone() {
    if (active) markDone.mutate(active.id)
    dismiss()
  }

  function onSnooze() {
    if (active) {
      silenced.current.set(active.id, Date.now() + SNOOZE_MINUTES * 60_000)
    }
    dismiss()
  }

  function onSkip() {
    // Skipping still restarts the cycle — otherwise it would come straight
    // back, which is what "skip" is asking it not to do.
    if (active) markDone.mutate(active.id)
    dismiss()
  }

  // Escape is the same as snooze: quiet now, ask again shortly.
  useEffect(() => {
    if (!active) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onSnooze()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!active) return null

  const Icon = reminderIcon(active.key)
  const advice = ADVICE[active.key] ?? `Take a short break: ${active.label.toLowerCase()}.`
  const doneLabel = DONE_LABEL[active.key] ?? 'Done'

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="reminder-alert-title"
      aria-describedby="reminder-alert-advice"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim/60 p-4
                 backdrop-blur-sm"
    >
      <div className="w-full max-w-md animate-fade-in rounded-card border border-line bg-card
                      p-7 text-center shadow-popover">
        <span
          aria-hidden="true"
          className="mx-auto grid h-20 w-20 place-items-center rounded-full border
                     border-accent/30 bg-accent-wash"
        >
          <Icon className="h-9 w-9 text-accent-text" strokeWidth={1.5} />
        </span>

        <p className="mt-5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
          Time for a break
        </p>
        <h2
          id="reminder-alert-title"
          className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink"
        >
          {active.label}
        </h2>
        <p id="reminder-alert-advice" className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-ink-muted">
          {advice}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button type="button" autoFocus onClick={onDone} className="fl-btn-primary">
            <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            {doneLabel}
          </button>
          <button type="button" onClick={onSnooze} className="fl-btn-secondary">
            Snooze {SNOOZE_MINUTES} min
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="flex min-h-touch items-center gap-1.5 rounded-control px-3 text-sm
                       text-ink-muted transition-colors hover:bg-hover hover:text-ink"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            Skip
          </button>
        </div>

        <p className="mt-5 text-xs text-ink-faint" aria-live="off">
          Ringing for {formatRinging(ringingFor)} · it keeps going until you choose
        </p>
      </div>
    </div>
  )
}
