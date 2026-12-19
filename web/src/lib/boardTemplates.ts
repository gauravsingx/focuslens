/** Starting layouts for a new board.
 *
 * A template is nothing but pre-placed items: the same notes, text and shapes
 * anyone could drag out by hand. There is no template type stored anywhere, so
 * a board made from one is an ordinary board a second later, and nothing has
 * to migrate when a template changes.
 *
 * Coordinates are board space. They start near the origin because the canvas
 * opens there, and they are laid out to fit a laptop screen at 100% zoom.
 */
import type { BoardItem, BoardItemKind } from '@/lib/types'

export interface BoardTemplate {
  key: string
  label: string
  hint: string
  /** Built fresh each time, so two boards never share item ids. */
  build: () => BoardItem[]
}

const NOTE = { width: 200, height: 140 }
const HEADING = { width: 240, height: 44 }

let counter = 0

function item(
  kind: BoardItemKind,
  x: number,
  y: number,
  text: string,
  options: { width?: number; height?: number; color?: string } = {},
): BoardItem {
  counter += 1
  const size = kind === 'text' ? HEADING : NOTE
  return {
    id: `t${Date.now().toString(36)}${counter.toString(36)}`,
    kind,
    x,
    y,
    width: options.width ?? size.width,
    height: options.height ?? size.height,
    text,
    color: options.color ?? 'butter',
    z: counter,
  }
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const WEEK_COLUMN = 220

export const BOARD_TEMPLATES: BoardTemplate[] = [
  {
    key: 'blank',
    label: 'Blank',
    hint: 'An empty canvas.',
    build: () => [],
  },
  {
    key: 'weekly',
    label: 'Weekly plan',
    hint: 'Seven day columns, one note under each.',
    build: () => {
      const items: BoardItem[] = []
      DAYS.forEach((day, index) => {
        const x = 80 + index * WEEK_COLUMN
        items.push(item('text', x, 60, day, { width: 180, height: 40 }))
        items.push(
          item('note', x, 112, '', {
            width: 180,
            height: 150,
            // Weekdays and the weekend read as two different kinds of time.
            color: index < 5 ? 'butter' : 'sky',
          }),
        )
      })
      return items
    },
  },
  {
    key: 'brainstorm',
    label: 'Brainstorm',
    hint: 'A question in the middle, ideas around it.',
    build: () => [
      item('text', 420, 60, 'What are we trying to solve?', { width: 320, height: 44 }),
      item('ellipse', 455, 250, '', { width: 240, height: 240, color: 'lilac' }),
      item('note', 150, 180, '', { color: 'butter' }),
      item('note', 150, 380, '', { color: 'blush' }),
      item('note', 790, 180, '', { color: 'mint' }),
      item('note', 790, 380, '', { color: 'sky' }),
      item('note', 470, 560, '', { color: 'butter' }),
    ],
  },
  {
    key: 'exam',
    label: 'Exam prep',
    hint: 'Topics to cover, revising, and done.',
    build: () => {
      const columns = [
        { title: 'To cover', color: 'blush' },
        { title: 'Revising', color: 'butter' },
        { title: 'Confident', color: 'mint' },
      ]
      const items: BoardItem[] = []
      columns.forEach((column, index) => {
        const x = 120 + index * 300
        // Heading plus one example note, the same shape as the weekly plan.
        // A tinted rectangle behind each column was tried and dropped: a
        // sticky colour is far too strong to sit behind sticky notes.
        items.push(item('text', x, 60, column.title, { width: 240, height: 40 }))
        items.push(
          item('note', x, 112, index === 0 ? 'A topic, one per note' : '', {
            width: 240,
            height: 130,
            color: column.color,
          }),
        )
      })
      return items
    },
  },
]

export const DEFAULT_TEMPLATE = BOARD_TEMPLATES[0]
