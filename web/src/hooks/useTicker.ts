/**
 * Re-render once a second while `active`.
 *
 * This only triggers renders; it never holds the countdown value. The remaining
 * time is always recomputed from a timestamp, so a throttled background tab
 * loses display updates but never loses time.
 */
import { useEffect, useState } from 'react'

export function useTicker(active: boolean, intervalMs = 1000): number {
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setTick((value) => value + 1), intervalMs)

    // A tab returning to the foreground should repaint immediately rather than
    // waiting up to a second.
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTick((value) => value + 1)
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, intervalMs])

  return tick
}
