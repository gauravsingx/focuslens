/** Light/dark switch. One button, because two states need one control.
 *
 * The icon shows the theme you would get by pressing it, which is the
 * convention people already expect from this control.
 */
import { Moon, Sun } from 'lucide-react'

import { useTheme } from '@/lib/theme'

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { resolved, toggle } = useTheme()
  const next = resolved === 'dark' ? 'light' : 'dark'

  return (
    <button
      type="button"
      onClick={toggle}
      title={`Switch to ${next} mode`}
      aria-label={`Switch to ${next} mode`}
      className={`flex min-h-touch min-w-touch items-center justify-center rounded-control
                  text-ink-muted transition-colors hover:bg-hover hover:text-ink ${className}`}
    >
      {resolved === 'dark' ? (
        <Sun className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Moon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
      )}
    </button>
  )
}
