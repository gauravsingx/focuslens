/** The colours a board item can wear.
 *
 * Each carries its own ink, because a sticky note is a tinted surface that
 * needs its own contrast rather than borrowing the page's. All of them clear
 * 4.5:1 for body text against their own fill, in both themes — the fills are
 * fixed, so a yellow sticky is yellow whether the app is light or dark.
 */
export interface BoardColor {
  key: string
  label: string
  fill: string
  border: string
  ink: string
}

/** The five offered in the picker: one warm, one soft, one cool, one green,
 *  one violet, which is enough to group things without turning a board into a
 *  paint chart. */
export const BOARD_COLORS: BoardColor[] = [
  { key: 'butter', label: 'Butter', fill: '#FCEFA6', border: '#E8D77C', ink: '#3A2F05' },
  { key: 'blush', label: 'Blush', fill: '#FBD5DD', border: '#EDB3C0', ink: '#45131F' },
  { key: 'mint', label: 'Mint', fill: '#C7EFC9', border: '#9FD7A3', ink: '#123317' },
  { key: 'sky', label: 'Sky', fill: '#C5DFFA', border: '#9CC4EE', ink: '#0F2742' },
  { key: 'lilac', label: 'Lilac', fill: '#DCD2FB', border: '#BCACF1', ink: '#241545' },
]

/** Colours that boards made before the picker shrank may still be wearing.
 *
 * They are not offered any more, but they still resolve: a board is the
 * user's own work, and silently repainting their notes because the palette
 * changed would be a worse answer than keeping two extra entries here.
 */
const RETIRED_COLORS: BoardColor[] = [
  { key: 'peach', label: 'Peach', fill: '#FBD9BC', border: '#EEBE96', ink: '#452508' },
  { key: 'paper', label: 'Paper', fill: '#FFFFFF', border: '#D6D9E3', ink: '#131425' },
]

const BY_KEY = new Map(
  [...BOARD_COLORS, ...RETIRED_COLORS].map((color) => [color.key, color]),
)

/** Always returns a colour; an unknown key falls back to the first. */
export function boardColor(key: string | null | undefined): BoardColor {
  return BY_KEY.get(key ?? 'butter') ?? BOARD_COLORS[0]
}
