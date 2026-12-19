/** The app's theme: the choice, where it is stored, and how it is applied.
 *
 * There are seven palettes plus "system". The token blocks live in index.css
 * under `[data-theme='…']`; this file only decides which one is on. "system"
 * follows the OS between Light and Dark, but it is not the default: a new
 * visitor gets Light, so the app looks the same to everyone until they choose
 * otherwise. Someone who wants the OS to decide can still pick System.
 *
 * The attribute goes on <html>, which is also where index.html's inline
 * script puts it before first paint, so nobody sees the wrong theme flash.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

export type ThemeKey = 'light' | 'dark' | 'nature' | 'cozy' | 'ocean' | 'dusk' | 'paper'
export type ThemeChoice = ThemeKey | 'system'

export const THEME_STORAGE_KEY = 'focuslens.theme'

export interface ThemeInfo {
  key: ThemeKey
  label: string
  hint: string
  /** Whether the surface is dark, which decides `color-scheme`. */
  dark: boolean
  /** The swatch in the picker. */
  swatch: string
  /** A miniature of the theme for the preview tile. */
  page: string
  card: string
  line: string
}

/** Deliberately the same names as the note backgrounds: one vocabulary for
 *  "what should this look like", whether it is one note or the whole app. */
export const THEMES: ThemeInfo[] = [
  {
    key: 'light',
    label: 'Light',
    hint: 'The daylight palette',
    dark: false,
    swatch: '#FFFFFF',
    page: '#FAFAFC',
    card: '#FFFFFF',
    line: '#E6E8F0',
  },
  {
    key: 'dark',
    label: 'Dark',
    hint: 'Near-black blue, easy at night',
    dark: true,
    swatch: 'linear-gradient(140deg, #1A1C31, #0A0A16)',
    page: '#0A0A16',
    card: '#121325',
    line: '#24263B',
  },
  {
    key: 'nature',
    label: 'Nature',
    hint: 'Soft green, like working near a window',
    dark: false,
    swatch: 'linear-gradient(140deg, #F2F8F0, #CFE4CC)',
    page: '#F2F8F0',
    card: '#FFFFFF',
    line: '#CBE0C8',
  },
  {
    key: 'cozy',
    label: 'Cozy',
    hint: 'Warm paper and lamplight',
    dark: false,
    swatch: 'linear-gradient(140deg, #FBF4E9, #EFDCC0)',
    page: '#FBF4E9',
    card: '#FFFDF8',
    line: '#E8D5BA',
  },
  {
    key: 'ocean',
    label: 'Ocean',
    hint: 'Cool blue, calm and quiet',
    dark: false,
    swatch: 'linear-gradient(140deg, #F0F6FD, #CFE2F6)',
    page: '#F0F6FD',
    card: '#FFFFFF',
    line: '#C5DCF2',
  },
  {
    key: 'dusk',
    label: 'Dusk',
    hint: 'Dim and low-contrast, softer than Dark',
    dark: true,
    swatch: 'linear-gradient(140deg, #3A3E5C, #1E2030)',
    page: '#1E2030',
    card: '#2B2E45',
    line: '#3C4060',
  },
  {
    key: 'paper',
    label: 'Paper',
    hint: 'Plain grey, like a notebook page',
    dark: false,
    swatch: 'linear-gradient(140deg, #FAFAFC, #E7E9F1)',
    page: '#FAFAFC',
    card: '#FFFFFF',
    line: '#DFE2EC',
  },
]

const BY_KEY = new Map(THEMES.map((theme) => [theme.key, theme]))

export function themeInfo(key: ThemeKey): ThemeInfo {
  return BY_KEY.get(key) ?? THEMES[0]
}

interface ThemeValue {
  /** What the user picked, which may be "system". */
  choice: ThemeChoice
  /** What that currently resolves to. */
  resolved: ThemeKey
  /** True when the resolved theme has a dark surface. */
  isDark: boolean
  setChoice: (choice: ThemeChoice) => void
  /** Flip between a light and a dark palette, for the top-bar switch. */
  toggle: () => void
}

const ThemeContext = createContext<ThemeValue | null>(null)

function systemTheme(): ThemeKey {
  return typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function isThemeChoice(value: string | null): value is ThemeChoice {
  return value === 'system' || BY_KEY.has(value as ThemeKey)
}

function storedChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (isThemeChoice(saved)) return saved
  } catch {
    // Private mode or storage disabled: nothing was ever chosen here.
  }
  return 'light'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(storedChoice)
  const [system, setSystem] = useState<ThemeKey>(systemTheme)

  // Follow the OS while the choice is "system".
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystem(media.matches ? 'dark' : 'light')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const resolved: ThemeKey = choice === 'system' ? system : choice
  const isDark = themeInfo(resolved).dark

  useEffect(() => {
    document.documentElement.dataset.theme = resolved
  }, [resolved])

  const setChoice = useCallback((next: ThemeChoice) => {
    setChoiceState(next)
    try {
      if (next === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
      else localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Not being able to remember the choice is not worth failing over.
    }
  }, [])

  const toggle = useCallback(() => {
    // From a tinted theme, the switch goes to that family's plain opposite
    // rather than jumping to a palette the user never chose.
    setChoice(isDark ? 'light' : 'dark')
  }, [isDark, setChoice])

  const value = useMemo(
    () => ({ choice, resolved, isDark, setChoice, toggle }),
    [choice, resolved, isDark, setChoice, toggle],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used inside a ThemeProvider.')
  return value
}
