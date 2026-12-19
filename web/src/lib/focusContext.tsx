/**
 * Hosts the one live focus session for the whole app.
 *
 * The timer lives above the router so it keeps running while the user moves
 * between Today, Insights and the rest -- and so the pill, the panel and the
 * check-in all read the same state.
 */
import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { useFocusSession } from '@/hooks/useFocusSession'
import { useAuth } from '@/lib/auth'
import type { FocusSessionController } from '@/hooks/useFocusSession'
import type { Task } from '@/lib/types'

const NOTIFY_KEY = 'focuslens.notifyOnEnd'

interface FocusContextValue {
  controller: FocusSessionController
  panelOpen: boolean
  openPanel: () => void
  closePanel: () => void
  /** The pill in the top bar: pressing it again puts the panel away. */
  togglePanel: () => void
  pendingTask: Task | null
  /** Open the panel pre-loaded with a task, from a task card's play button. */
  startFocusOn: (task: Task) => void
  notifyOnEnd: boolean
  setNotifyOnEnd: (value: boolean) => void
  activeTaskId: string | null
}

const FocusContext = createContext<FocusContextValue | null>(null)

export function FocusProvider({ children }: { children: ReactNode }) {
  const [notifyOnEnd, setNotifyOnEndState] = useState(
    () => localStorage.getItem(NOTIFY_KEY) === 'true',
  )
  const [panelOpen, setPanelOpen] = useState(false)
  const [pendingTask, setPendingTask] = useState<Task | null>(null)

  const { user } = useAuth()
  const controller = useFocusSession(notifyOnEnd, Boolean(user))

  const setNotifyOnEnd = useCallback((value: boolean) => {
    localStorage.setItem(NOTIFY_KEY, String(value))
    setNotifyOnEndState(value)
  }, [])

  const startFocusOn = useCallback((task: Task) => {
    setPendingTask(task)
    setPanelOpen(true)
  }, [])

  const value = useMemo<FocusContextValue>(
    () => ({
      controller,
      panelOpen,
      openPanel: () => setPanelOpen(true),
      closePanel: () => setPanelOpen(false),
      togglePanel: () => setPanelOpen((value) => !value),
      pendingTask,
      startFocusOn,
      notifyOnEnd,
      setNotifyOnEnd,
      activeTaskId: controller.isLive ? (controller.session?.task_id ?? null) : null,
    }),
    [controller, panelOpen, pendingTask, startFocusOn, notifyOnEnd, setNotifyOnEnd],
  )

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
}

export function useFocus(): FocusContextValue {
  const context = useContext(FocusContext)
  if (!context) throw new Error('useFocus must be used inside <FocusProvider>.')
  return context
}
