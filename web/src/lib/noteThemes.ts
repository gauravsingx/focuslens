/** Backgrounds a note can wear.
 *
 * The server stores only the key (see NOTE_THEMES in models.py); every colour
 * lives here, so the look can be retuned without a migration. Each theme
 * carries its own ink colours rather than relying on the page tokens, because
 * a tinted surface needs its own contrast — all of these clear 4.5:1 for body
 * text and 3:1 for the muted meta line. 'Plain' is the exception: it points at
 * the app's own tokens, so it follows light and dark with everything else.
 */
export type NoteThemeKey = 'plain' | 'nature' | 'cozy' | 'ocean' | 'dusk' | 'paper'

export interface NoteTheme {
  key: NoteThemeKey
  /** Shown in the picker. */
  label: string
  /** One line on what it is for, used as the control's title text. */
  hint: string
  /** The editor surface. */
  surface: string
  /** Border for the editor and for a list row wearing this theme. */
  border: string
  /** Body text on `surface`. */
  ink: string
  /** Meta and placeholder text on `surface`. */
  inkMuted: string
  /** The swatch in the picker, and the stripe on a list row. */
  swatch: string
}

export const NOTE_THEMES: NoteTheme[] = [
  {
    key: 'plain',
    label: 'Plain',
    hint: 'Follows the app theme, nothing in the way',
    // The one theme that is not a fixed colour: it tracks the app's own
    // surface, so the default note is never a glaring white card at night.
    surface: 'rgb(var(--card))',
    border: 'rgb(var(--line))',
    ink: 'rgb(var(--ink))',
    inkMuted: 'rgb(var(--ink-muted))',
    swatch: 'rgb(var(--well))',
  },
  {
    key: 'nature',
    label: 'Nature',
    hint: 'Soft green, like working near a window',
    surface: 'linear-gradient(170deg, #F2F8F0 0%, #E6F2E4 55%, #DCEBDB 100%)',
    border: '#CBE0C8',
    ink: '#16301F',
    inkMuted: '#4A6B52',
    swatch: 'linear-gradient(140deg, #F2F8F0, #CFE4CC)',
  },
  {
    key: 'cozy',
    label: 'Cozy',
    hint: 'Warm paper and lamplight',
    surface: 'linear-gradient(170deg, #FBF4E9 0%, #F7EBD9 55%, #F2E2CC 100%)',
    border: '#E8D5BA',
    ink: '#33240F',
    inkMuted: '#6E5739',
    swatch: 'linear-gradient(140deg, #FBF4E9, #EFDCC0)',
  },
  {
    key: 'ocean',
    label: 'Ocean',
    hint: 'Cool blue, calm and quiet',
    surface: 'linear-gradient(170deg, #F0F6FD 0%, #E3EEFB 55%, #D7E7F8 100%)',
    border: '#C5DCF2',
    ink: '#11263C',
    inkMuted: '#45627E',
    swatch: 'linear-gradient(140deg, #F0F6FD, #CFE2F6)',
  },
  {
    key: 'dusk',
    label: 'Dusk',
    hint: 'Dim and low-contrast, easy at night',
    surface: 'linear-gradient(170deg, #2B2E45 0%, #24273A 55%, #1E2030 100%)',
    border: '#3C4060',
    ink: '#EDEEF5',
    inkMuted: '#A3A8C2',
    swatch: 'linear-gradient(140deg, #3A3E5C, #1E2030)',
  },
  {
    key: 'paper',
    label: 'Paper',
    hint: 'Plain grey card, like a notebook page',
    surface: 'linear-gradient(170deg, #FAFAFC 0%, #F3F4F8 55%, #ECEEF4 100%)',
    border: '#DFE2EC',
    ink: '#131425',
    inkMuted: '#5C6177',
    swatch: 'linear-gradient(140deg, #FAFAFC, #E7E9F1)',
  },
]

const BY_KEY = new Map(NOTE_THEMES.map((theme) => [theme.key, theme]))

/** Always returns a theme: an unknown key from an older client falls back. */
export function noteTheme(key: string | null | undefined): NoteTheme {
  return BY_KEY.get((key ?? 'plain') as NoteThemeKey) ?? NOTE_THEMES[0]
}
