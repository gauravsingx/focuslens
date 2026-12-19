/** Sidebar + top bar frame shared by every signed-in screen. */
import { useState } from 'react'
import type { ReactNode } from 'react'

import { CheckInCard } from '@/components/CheckInCard'
import { ReminderAlert } from '@/components/ReminderAlert'
import { Sidebar } from '@/components/Sidebar'
import { TimerPanel } from '@/components/TimerPanel'
import { TimerPill } from '@/components/TimerPill'
import { TopBar } from '@/components/TopBar'
import { useAuth } from '@/lib/auth'
import { useFocus } from '@/lib/focusContext'

export function AppShell({
  title,
  children,
  /** Two-column screens such as Notes need more room than a reading column. */
  wide = false,
  /** The board canvas fills the window itself, so the shell adds no padding. */
  flush = false,
}: {
  title: string
  children: ReactNode
  wide?: boolean
  flush?: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { user } = useAuth()
  const {
    controller,
    panelOpen,
    closePanel,
    togglePanel,
    pendingTask,
    notifyOnEnd,
    setNotifyOnEnd,
  } = useFocus()

  const session = controller.session
  const showCheckIn = Boolean(session && controller.needsCheckIn)

  return (
    <div className="flex min-h-screen bg-page">
      <ReminderAlert />

      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={title}
          onOpenMenu={() => setMenuOpen(true)}
          timerSlot={<TimerPill controller={controller} onOpen={togglePanel} />}
        />

        <main
          className={
            flush
              ? 'w-full flex-1'
              : `mx-auto w-full flex-1 px-4 py-6 sm:px-6 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`
          }
        >
          {showCheckIn && session && (
            <div className="mb-6">
              <CheckInCard
                session={session}
                saving={controller.checkIn.isPending}
                onSkip={controller.dismissCheckIn}
                onSave={async (answer) => {
                  await controller.checkIn.mutateAsync(answer)
                }}
              />
            </div>
          )}
          {children}
        </main>
      </div>

      {user && (
        <TimerPanel
          controller={controller}
          user={user}
          pendingTask={pendingTask}
          open={panelOpen}
          onClose={closePanel}
          notifyOnEnd={notifyOnEnd}
          onNotifyChange={setNotifyOnEnd}
        />
      )}
    </div>
  )
}

/** Consistent empty state for a section with nothing in it. */
export function EmptyState({ message }: { message: string }) {
  // Dashed rather than solid: an empty slot should read as "room for
  // something", not as a card that happens to have nothing in it.
  return (
    <div
      className="rounded-frame border border-dashed border-line-strong px-4 py-8
                 text-center text-sm text-ink-muted"
    >
      {message}
    </div>
  )
}

/** Consistent error state with a retry affordance. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="fl-card flex flex-col items-center gap-3 px-4 py-8 text-center">
      <p className="text-sm text-overdue-fg">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="fl-btn-secondary">
          Try again
        </button>
      )}
    </div>
  )
}

/** Skeleton rows while a screen loads. */
export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, index) => (
        <li key={index} className="fl-card h-[72px] animate-pulse bg-card" />
      ))}
    </ul>
  )
}
