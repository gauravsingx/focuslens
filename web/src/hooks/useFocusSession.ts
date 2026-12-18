/**
 * The live focus session: server state, derived countdown, and the actions.
 *
 * Timing rule: every server reply is stored together with the local clock
 * reading at the moment it arrived. The countdown is then
 *
 *     remaining = serverRemaining - (now - arrivedAt)
 *
 * which is correct regardless of clock skew between browser and server, and
 * regardless of how long the tab was asleep. Nothing is ever decremented.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { apiRequest } from '@/lib/api'
import { focusSound } from '@/lib/sounds'
import { notifySessionEnded } from '@/lib/notifications'
import type { FocusSessionView, SessionMode, SoundKey, Task } from '@/lib/types'

interface Anchor {
  remainingSeconds: number | null
  elapsedSeconds: number
  arrivedAtMs: number
  running: boolean
}

export interface StartOptions {
  task?: Task | null
  mode: SessionMode
  plannedMinutes: number
  sound: SoundKey
}

export function useFocusSession(notifyOnEnd: boolean, signedIn: boolean) {
  const queryClient = useQueryClient()
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const endNotified = useRef<string | null>(null)

  const sessionQuery = useQuery({
    queryKey: ['session', 'active'],
    queryFn: () => apiRequest<FocusSessionView | null>('/sessions/active'),
    // Nothing to poll for until somebody is signed in.
    enabled: signedIn,
    // The server is the source of truth; re-sync periodically in case the
    // session was ended from another device or tab.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })

  const session = sessionQuery.data ?? null

  /** Re-anchor whenever the server tells us something new. */
  useEffect(() => {
    if (!session) {
      setAnchor(null)
      return
    }
    setAnchor({
      remainingSeconds: session.remaining_seconds,
      elapsedSeconds: session.elapsed_seconds,
      arrivedAtMs: Date.now(),
      running: session.status === 'active',
    })
  }, [
    session?.id,
    session?.status,
    session?.remaining_seconds,
    session?.extended_minutes,
    session?.paused_seconds,
  ])

  /** Seconds left right now. Null in flow mode and when nothing is running. */
  const readRemaining = useCallback((): number | null => {
    if (!anchor || anchor.remainingSeconds === null) return null
    if (!anchor.running) return anchor.remainingSeconds
    const drift = (Date.now() - anchor.arrivedAtMs) / 1000
    return Math.max(0, Math.round(anchor.remainingSeconds - drift))
  }, [anchor])

  /** Seconds focused so far, counting up. Used by flow mode and the ring. */
  const readElapsed = useCallback((): number => {
    if (!anchor) return 0
    if (!anchor.running) return anchor.elapsedSeconds
    const drift = (Date.now() - anchor.arrivedAtMs) / 1000
    return Math.max(0, Math.round(anchor.elapsedSeconds + drift))
  }, [anchor])

  function syncFromServer(updated: FocusSessionView | null) {
    queryClient.setQueryData(['session', 'active'], updated)
    void queryClient.invalidateQueries({ queryKey: ['today'] })
  }

  const start = useMutation({
    mutationFn: ({ task, mode, plannedMinutes, sound }: StartOptions) =>
      apiRequest<FocusSessionView>('/sessions/start', {
        method: 'POST',
        body: {
          task_id: task?.id ?? null,
          mode,
          planned_minutes: mode === 'flow' ? null : plannedMinutes,
          sound,
        },
      }),
    onSuccess: (updated) => {
      endNotified.current = null
      syncFromServer(updated)
      void focusSound.play(updated.sound)
    },
  })

  function action(path: string, body?: unknown) {
    const id = session?.id
    if (!id) return Promise.reject(new Error('No session is running.'))
    return apiRequest<FocusSessionView>(`/sessions/${id}/${path}`, { method: 'POST', body })
  }

  const pause = useMutation({
    mutationFn: () => action('pause'),
    onSuccess: (updated) => {
      syncFromServer(updated)
      focusSound.suspend()
    },
  })

  const resume = useMutation({
    mutationFn: () => action('resume'),
    onSuccess: (updated) => {
      syncFromServer(updated)
      void focusSound.resume()
    },
  })

  const extend = useMutation({
    mutationFn: (minutes: number) => action('extend', { minutes }),
    onSuccess: (updated) => {
      endNotified.current = null
      syncFromServer(updated)
    },
  })

  const changeSound = useMutation({
    mutationFn: (sound: SoundKey) => action('sound', { sound }),
    onSuccess: (updated) => {
      syncFromServer(updated)
      void focusSound.play(updated.sound)
    },
  })

  const finish = useMutation({
    mutationFn: () => action('finish'),
    onSuccess: (updated) => {
      syncFromServer(updated)
      focusSound.stop()
    },
  })

  const stop = useMutation({
    mutationFn: () => action('stop'),
    onSuccess: () => {
      queryClient.setQueryData(['session', 'active'], null)
      void queryClient.invalidateQueries({ queryKey: ['today'] })
      focusSound.stop()
    },
  })

  const checkIn = useMutation({
    mutationFn: (body: { finished: string; energy: number; distractions: string[] }) => {
      const id = session?.id
      if (!id) return Promise.reject(new Error('No session to check in on.'))
      return apiRequest(`/sessions/${id}/check-in`, { method: 'POST', body })
    },
    onSuccess: () => {
      queryClient.setQueryData(['session', 'active'], null)
      void queryClient.invalidateQueries({ queryKey: ['today'] })
      void queryClient.invalidateQueries({ queryKey: ['insights'] })
    },
  })

  /**
   * Dismiss the check-in without answering it.
   *
   * The session stays completed and still counts towards focus minutes; it just
   * has no check-in, so it contributes no quality score. Cleared locally only --
   * reloading brings the card back, which is the behaviour we want for a prompt
   * the user merely postponed.
   */
  const dismissCheckIn = useCallback(() => {
    queryClient.setQueryData(['session', 'active'], null)
  }, [queryClient])

  /**
   * When a countdown reaches zero, finish it once -- the server decides the
   * final numbers, so this just asks it to close the session.
   */
  const autoFinish = useCallback(() => {
    if (!session || session.status !== 'active' || session.mode === 'flow') return
    if (endNotified.current === session.id) return
    const left = readRemaining()
    if (left === null || left > 0) return

    endNotified.current = session.id
    if (notifyOnEnd) {
      notifySessionEnded(session.task_title, session.planned_minutes)
    }
    finish.mutate()
  }, [session, readRemaining, notifyOnEnd, finish])

  const isLive = session?.status === 'active' || session?.status === 'paused'

  return useMemo(
    () => ({
      session,
      isLoading: sessionQuery.isLoading,
      isLive,
      needsCheckIn: Boolean(session?.needs_check_in),
      readRemaining,
      readElapsed,
      autoFinish,
      dismissCheckIn,
      start,
      pause,
      resume,
      extend,
      changeSound,
      finish,
      stop,
      checkIn,
    }),
    [
      session,
      sessionQuery.isLoading,
      isLive,
      readRemaining,
      readElapsed,
      autoFinish,
      dismissCheckIn,
      start,
      pause,
      resume,
      extend,
      changeSound,
      finish,
      stop,
      checkIn,
    ],
  )
}

export type FocusSessionController = ReturnType<typeof useFocusSession>
