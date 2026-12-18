/** The app bar: a breadcrumb, notifications, the timer pill and the theme switch.
 *
 * The title reads as "FocusLens / Today" rather than just "Today", so the
 * current screen is always placed inside the app rather than floating.
 */
import type { ReactNode } from 'react'
import { Bell, Menu } from 'lucide-react'

import { ThemeToggle } from '@/components/ThemeToggle'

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
    <header className="sticky top-0 z-30 border-b border-line bg-page/85 backdrop-blur-md">
      <div className="flex items-center gap-2 px-4 py-2.5 sm:px-6">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open menu"
          className="fl-btn-ghost min-w-touch px-2 lg:hidden"
        >
          <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex items-center gap-1.5 text-sm">
            <li className="hidden text-ink-muted sm:block">FocusLens</li>
            <li aria-hidden="true" className="hidden text-ink-faint sm:block">
              /
            </li>
            <li className="min-w-0 truncate font-semibold text-ink" aria-current="page">
              {title}
            </li>
          </ol>
        </nav>

        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={
            notificationCount > 0 ? `Notifications (${notificationCount} new)` : 'Notifications'
          }
          className="relative flex min-h-touch min-w-touch items-center justify-center
                     rounded-control text-ink-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          {notificationCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent
                         ring-2 ring-page"
            />
          )}
        </button>

        {timerSlot}

        <ThemeToggle />
      </div>
    </header>
  )
}
