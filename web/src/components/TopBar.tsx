/** Page title, notifications bell, and a slot for the timer pill. */
import type { ReactNode } from 'react'
import { Bell, Menu } from 'lucide-react'

interface TopBarProps {
  title: string
  onOpenMenu: () => void
  /** The timer pill is injected so the bar itself stays free of timer logic. */
  timerSlot?: ReactNode
  notificationCount?: number
  onOpenNotifications?: () => void
}

export function TopBar({
  title,
  onOpenMenu,
  timerSlot,
  notificationCount = 0,
  onOpenNotifications,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-page/90 backdrop-blur">
      <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open menu"
          className="fl-btn-ghost min-w-touch px-2 lg:hidden"
        >
          <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <h1 className="flex-1 truncate text-lg font-semibold tracking-tight text-ink">{title}</h1>

        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={
            notificationCount > 0 ? `Notifications (${notificationCount} new)` : 'Notifications'
          }
          className="fl-btn-ghost relative min-w-touch px-2"
        >
          <Bell className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          {notificationCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent"
            />
          )}
        </button>

        {timerSlot}
      </div>
    </header>
  )
}
