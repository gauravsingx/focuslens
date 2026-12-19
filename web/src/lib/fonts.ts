/** The typefaces a sticky note or a note can be written in.
 *
 * Four, not a font menu: enough that a board can look like a board and a
 * long note can look like something you want to read, without turning either
 * into a design exercise. The key is what is stored; the stack lives here so
 * it can be retuned without touching anyone's data.
 */
export interface FontChoice {
  key: string
  /** Shown in the picker. */
  label: string
  /** A word set in the face itself, so the picker shows what it does. */
  sample: string
  stack: string
}

export const FONTS: FontChoice[] = [
  {
    key: 'sans',
    label: 'Sans',
    sample: 'Aa',
    stack: "'Inter', ui-sans-serif, system-ui, sans-serif",
  },
  {
    key: 'serif',
    label: 'Serif',
    sample: 'Aa',
    stack: "'Lora', ui-serif, Georgia, serif",
  },
  {
    key: 'mono',
    label: 'Mono',
    sample: 'Aa',
    stack: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
  },
  {
    key: 'marker',
    label: 'Marker',
    sample: 'Aa',
    stack: "'Caveat', ui-rounded, 'Segoe Print', cursive",
  },
]

const BY_KEY = new Map(FONTS.map((font) => [font.key, font]))

/** Always returns a face; an unknown or missing key reads as Sans. */
export function fontStack(key: string | null | undefined): string {
  return (BY_KEY.get(key ?? 'sans') ?? FONTS[0]).stack
}

/** Marker is drawn much smaller than the rest at the same size, so anything
 *  set in it is scaled up to sit level with the others. */
export function fontScale(key: string | null | undefined): number {
  return key === 'marker' ? 1.35 : 1
}
