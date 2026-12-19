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

/** Eight: warm through cool, plus a plain white for anything that should not
 *  read as colour-coded at all. Enough to group a board without turning it
 *  into a paint chart. */
export const BOARD_COLORS: BoardColor[] = [
  { key: 'butter', label: 'Butter', fill: '#FCEFA6', border: '#E8D77C', ink: '#3A2F05' },
  { key: 'peach', label: 'Peach', fill: '#FBD9BC', border: '#EEBE96', ink: '#452508' },
  { key: 'blush', label: 'Blush', fill: '#FBD5DD', border: '#EDB3C0', ink: '#45131F' },
  { key: 'mint', label: 'Mint', fill: '#C7EFC9', border: '#9FD7A3', ink: '#123317' },
  { key: 'sage', label: 'Sage', fill: '#D9E7CF', border: '#B4CCA4', ink: '#1E2F14' },
  { key: 'sky', label: 'Sky', fill: '#C5DFFA', border: '#9CC4EE', ink: '#0F2742' },
  { key: 'lilac', label: 'Lilac', fill: '#DCD2FB', border: '#BCACF1', ink: '#241545' },
  { key: 'paper', label: 'Paper', fill: '#FFFFFF', border: '#D6D9E3', ink: '#131425' },
]

const BY_KEY = new Map(BOARD_COLORS.map((color) => [color.key, color]))

/** Always returns a colour; an unknown key falls back to the first. */
export function boardColor(key: string | null | undefined): BoardColor {
  return BY_KEY.get(key ?? 'butter') ?? BOARD_COLORS[0]
}
