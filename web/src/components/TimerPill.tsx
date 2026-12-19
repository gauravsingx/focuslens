/** The blue pill in the top bar: remaining time plus a pause/play icon. */
import { Pause, Play, Timer } from 'lucide-react'

import { useTicker } from '@/hooks/useTicker'
import { formatClock } from '@/lib/format'
import type { FocusSessionController } from '@/hooks/useFocusSession'

interface TimerPillProps {
  controller: FocusSessionController
  onOpen: () => void
}

export function TimerPill({ controller, onOpen }: TimerPillProps) {
  const { session, isLive, readRemaining, readElapsed, autoFinish } = controller

  // Only tick while a session is actually running.
  useTicker(session?.status === 'active')

  // Checked on every render, so the session closes itself the moment it is due.
  autoFinish()

  if (!isLive || !session) {
    return (
      <button
        type="button"
        onClick={onOpen}
        data-timer-toggle=""
        className="fl-btn-secondary px-3"
        aria-label="Open the focus timer"
      >
        <Timer className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        <span className="hidden sm:inline">Focus</span>
      </button>
    )
  }

  const remaining = readRemaining()
  const display = remaining === null ? formatClock(readElapsed()) : formatClock(remaining)
  const paused = session.status === 'paused'

  return (
    <button
      type="button"
      onClick={onOpen}
      data-timer-toggle=""
      aria-label={`${paused ? 'Paused' : 'Focusing'}, ${display} ${
        remaining === null ? 'elapsed' : 'remaining'
      }. Open the focus timer.`}
      className={`fl-btn px-4 text-white shadow-brand hover:shadow-brand-hover ${
        paused ? 'bg-cobalt-btn opacity-80' : 'bg-cobalt-btn'
      }`}
    >
      <span className="font-semibold tabular-nums">{display}</span>
      {paused ? (
        <Play className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      ) : (
        <Pause className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      )}
    </button>
  )
}
