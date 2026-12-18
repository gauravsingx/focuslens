/** Appearance: the whole app's palette.
 *
 * Same vocabulary and the same control as the note backgrounds — a swatch, a
 * name and a tick — because it answers the same question at a larger scale.
 * "System" sits alongside them because "follow my device" is a real answer
 * that a list of fixed palettes cannot express.
 */
import { Check, Monitor } from 'lucide-react'

import { THEMES, useTheme } from '@/lib/theme'
import type { ThemeChoice } from '@/lib/theme'

export function AppearanceSettings() {
  const { choice, resolved, setChoice } = useTheme()
  const current = THEMES.find((theme) => theme.key === resolved) ?? THEMES[0]

  const options: {
    key: ThemeChoice
    label: string
    hint: string
    swatch: string
    system?: boolean
  }[] = [
    {
      key: 'system',
      label: 'System',
      hint: 'Follows your device, and changes with it',
      swatch: 'linear-gradient(110deg, #FFFFFF 0 50%, #0A0A16 50% 100%)',
      system: true,
    },
    ...THEMES.map((theme) => ({
      key: theme.key as ThemeChoice,
      label: theme.label,
      hint: theme.hint,
      swatch: theme.swatch,
    })),
  ]

  return (
    <section className="fl-card p-5" aria-labelledby="appearance-heading">
      <h2 id="appearance-heading" className="text-sm font-semibold text-ink">
        Appearance
      </h2>
      <p className="mt-1 text-sm text-ink-muted">
        The palette for the whole app. A note can still carry its own background
        on top of this.
      </p>

      <div role="radiogroup" aria-label="Theme" className="mt-4 flex flex-wrap gap-2">
        {options.map((option) => {
          const selected = choice === option.key
          return (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={selected}
              title={option.hint}
              onClick={() => setChoice(option.key)}
              className={`flex min-h-touch items-center gap-2 rounded-full border px-3 py-1.5
                          text-sm font-medium transition-colors active:scale-[0.97] ${
                            selected
                              ? 'border-accent bg-accent-wash text-accent'
                              : 'border-line-strong text-ink-soft hover:bg-hover hover:text-ink'
                          }`}
            >
              <span
                aria-hidden="true"
                className="grid h-6 w-6 flex-none place-items-center rounded-full border
                           border-line-strong"
                style={{ background: option.swatch }}
              >
                {selected ? (
                  <Check
                    className="h-3.5 w-3.5 text-ink"
                    strokeWidth={2.5}
                    style={{ mixBlendMode: 'difference', color: '#FFFFFF' }}
                  />
                ) : option.system ? (
                  <Monitor className="h-3 w-3 text-ink-muted" strokeWidth={2} />
                ) : null}
              </span>
              {option.label}
            </button>
          )
        })}
      </div>

      {/* A line of the chosen palette in use, so the choice is visible without
          hunting for a screen that happens to show every token. */}
      <div
        className="mt-4 flex flex-wrap items-center gap-3 rounded-frame border border-line
                   bg-well p-3"
        aria-hidden="true"
      >
        <span className="rounded-control bg-card px-3 py-2 text-sm text-ink shadow-card">
          Card
        </span>
        <span className="rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-white">
          Button
        </span>
        <span className="rounded-full bg-accent-wash px-3 py-1.5 text-sm font-medium text-accent-text">
          Highlight
        </span>
        <span className="text-sm text-ink-muted">Muted text</span>
      </div>

      <p className="mt-3 text-xs text-ink-muted" aria-live="polite">
        {choice === 'system'
          ? `Your device is currently set to ${current.label.toLowerCase()}.`
          : `Using ${current.label}.`}
      </p>
    </section>
  )
}
