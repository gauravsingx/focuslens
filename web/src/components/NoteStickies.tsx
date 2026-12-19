/**
 * The pinboard at the foot of a note.
 *
 * A sticky sent over from a board arrives whole -- its words, its colour, its
 * typeface, the size it was given -- and lands here, on a surface of its own
 * below the writing. Giving it its own ground rather than floating it over
 * the prose is what keeps a note readable: the text is never covered, a drag
 * never selects the paragraph underneath, and the stickies read as a group
 * of pinned scraps instead of clutter dropped on the page.
 *
 * Each sticky sits at a slight angle, the way paper does, straightening as
 * soon as you take hold of it so that placing it is still precise.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { LayoutGrid, Trash2 } from 'lucide-react'

import { BOARD_COLORS, boardColor } from '@/lib/boardColors'
import { FONTS, fontScale, fontStack } from '@/lib/fonts'
import type { NoteTheme } from '@/lib/noteThemes'
import type { NoteItem } from '@/lib/types'

const MIN_SIZE = 90
const MIN_BOARD = 240
const PAD = 18
const GAP = 16

/** A fixed, gentle tilt per sticky, derived from its id so it never changes
 *  under the user's hands and never needs storing. */
function tiltOf(id: string): number {
  let hash = 0
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 997
  }
  return (hash / 997) * 4 - 2
}

interface Gesture {
  type: 'move' | 'resize'
  id: string
  startX: number
  startY: number
  originX: number
  originY: number
  originW: number
  originH: number
}

export function NoteStickies({
  items,
  theme,
  onChange,
}: {
  items: NoteItem[]
  theme: NoteTheme
  onChange: (next: NoteItem[]) => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)

  const selected = items.find((item) => item.id === selectedId) ?? null

  const barRef = useRef<HTMLDivElement>(null)
  const [bounds, setBounds] = useState({ bar: 0, surface: 0 })
  useLayoutEffect(() => {
    setBounds({
      bar: barRef.current?.offsetWidth ?? 0,
      surface: surfaceRef.current?.getBoundingClientRect().width ?? 0,
    })
  }, [selectedId, items.length])

  useEffect(() => {
    if (selectedId && !items.some((item) => item.id === selectedId)) setSelectedId(null)
  }, [items, selectedId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setEditingId(null)
      setSelectedId(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const update = useCallback(
    (id: string, changes: Partial<NoteItem>) => {
      onChange(items.map((item) => (item.id === id ? { ...item, ...changes } : item)))
    },
    [items, onChange],
  )

  // The pinboard is as tall as it needs to be, never shorter than a sensible
  // minimum, so a sticky dragged low has somewhere to be.
  const contentBottom = items.reduce((low, item) => Math.max(low, item.y + item.height), 0)
  const boardHeight = Math.max(MIN_BOARD, contentBottom + PAD)

  const clamp = useCallback(
    (x: number, y: number, w: number) => {
      const width = surfaceRef.current?.getBoundingClientRect().width ?? 0
      return {
        x: Math.min(Math.max(x, 0), Math.max(width - w, 0)),
        y: Math.max(y, 0),
      }
    },
    [],
  )

  function startGesture(event: ReactPointerEvent, item: NoteItem, type: 'move' | 'resize') {
    event.preventDefault()
    event.stopPropagation()
    setSelectedId(item.id)
    if (type === 'move' && editingId === item.id) return
    setDraggingId(item.id)
    gesture.current = {
      type,
      id: item.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: item.x,
      originY: item.y,
      originW: item.width,
      originH: item.height,
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: ReactPointerEvent) {
    const active = gesture.current
    if (!active) return
    const dx = event.clientX - active.startX
    const dy = event.clientY - active.startY
    if (active.type === 'move') {
      update(active.id, clamp(active.originX + dx, active.originY + dy, active.originW))
    } else {
      const width = surfaceRef.current?.getBoundingClientRect().width ?? Infinity
      update(active.id, {
        width: Math.min(Math.max(MIN_SIZE, active.originW + dx), width - active.originX),
        height: Math.max(MIN_SIZE, active.originH + dy),
      })
    }
  }

  function endGesture() {
    gesture.current = null
    setDraggingId(null)
  }

  /** Lay the stickies out in rows, left to right, keeping each one's own size. */
  function tidy() {
    const width = surfaceRef.current?.getBoundingClientRect().width ?? 0
    let x = PAD
    let y = PAD
    let rowHeight = 0
    const next = items.map((item) => {
      if (x > PAD && x + item.width > width - PAD) {
        x = PAD
        y += rowHeight + GAP
        rowHeight = 0
      }
      const placed = { ...item, x, y }
      x += item.width + GAP
      rowHeight = Math.max(rowHeight, item.height)
      return placed
    })
    setSelectedId(null)
    onChange(next)
  }

  if (items.length === 0) return null

  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3
          className="text-[11px] font-semibold uppercase tracking-[0.08em]"
          style={{ color: theme.inkMuted }}
        >
          Pinned · {items.length}
        </h3>
        <button
          type="button"
          onClick={tidy}
          className="flex min-h-touch items-center gap-1.5 rounded-control px-2 text-xs
                     font-medium transition-opacity hover:opacity-70
                     focus-visible:ring-2 focus-visible:ring-accent"
          style={{ color: theme.inkMuted }}
        >
          <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Tidy up
        </button>
      </div>

      <div
        ref={surfaceRef}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) setSelectedId(null)
        }}
        // select-none matters: without it a drag across the board runs the
        // browser's own text selection over everything it passes.
        className="relative select-none overflow-visible rounded-frame border transition-[height]
                   duration-200"
        style={{
          height: boardHeight,
          borderColor: theme.border,
          backgroundImage: 'radial-gradient(rgb(var(--ink-faint) / 0.3) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
          backgroundPosition: '9px 9px',
        }}
      >
        {selected && (
          <div
            ref={barRef}
            className="absolute z-30 flex max-w-full flex-nowrap items-center gap-1
                       overflow-x-auto rounded-full border border-line bg-card px-2 py-1.5
                       shadow-popover"
            style={{
              left: Math.min(Math.max(0, selected.x), Math.max(0, bounds.surface - bounds.bar)),
              // Above the sticky where there is room, below it at the very top
              // of the board, so the bar never covers the thing it acts on.
              top: selected.y >= 56 ? selected.y - 52 : selected.y + selected.height + 10,
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {BOARD_COLORS.map((color) => (
              <button
                key={color.key}
                type="button"
                title={color.label}
                aria-label={`${color.label} colour`}
                aria-pressed={selected.color === color.key}
                onClick={() => update(selected.id, { color: color.key })}
                className={`h-6 w-6 flex-none rounded-full border transition-transform
                            hover:scale-110 ${
                              selected.color === color.key
                                ? 'ring-2 ring-accent ring-offset-1 ring-offset-card'
                                : ''
                            }`}
                style={{ background: color.fill, borderColor: color.border }}
              />
            ))}
            <span className="mx-1 h-5 w-px flex-none bg-line" aria-hidden="true" />
            {FONTS.map((font) => (
              <button
                key={font.key}
                type="button"
                title={font.label}
                aria-label={`${font.label} typeface`}
                aria-pressed={selected.font === font.key}
                onClick={() => update(selected.id, { font: font.key })}
                style={{ fontFamily: font.stack }}
                className={`flex h-8 w-8 flex-none items-center justify-center rounded-full
                            text-sm leading-none transition-colors ${
                              selected.font === font.key
                                ? 'bg-accent-wash text-accent-text'
                                : 'text-ink-muted hover:bg-page'
                            }`}
              >
                {font.sample}
              </button>
            ))}
            <span className="mx-1 h-5 w-px flex-none bg-line" aria-hidden="true" />
            <button
              type="button"
              aria-label="Remove this sticky note"
              onClick={() => onChange(items.filter((item) => item.id !== selected.id))}
              className="flex h-9 w-9 flex-none items-center justify-center rounded-full
                         text-ink-muted transition-colors hover:bg-overdue-bg
                         hover:text-overdue-fg"
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}

        {items.map((item) => {
          const color = boardColor(item.color)
          const chosen = item.id === selectedId
          const busy = item.id === draggingId || item.id === editingId
          return (
            <div
              key={item.id}
              role="group"
              aria-label={`Sticky note${item.text ? `: ${item.text}` : ''}`}
              onPointerDown={(event) => startGesture(event, item, 'move')}
              onPointerMove={onPointerMove}
              onPointerUp={endGesture}
              onPointerCancel={endGesture}
              onDoubleClick={() => setEditingId(item.id)}
              className="absolute rounded-[12px]"
              style={{
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                zIndex: chosen || busy ? 20 : item.z,
                background: color.fill,
                border: `1px solid ${color.border}`,
                color: color.ink,
                // Two shadows: a tight contact edge and a soft spread, which
                // is what makes paper look like it is resting on something.
                boxShadow: busy
                  ? '0 10px 24px rgb(0 0 0 / 0.16), 0 2px 4px rgb(0 0 0 / 0.1)'
                  : '0 4px 10px rgb(0 0 0 / 0.08), 0 1px 2px rgb(0 0 0 / 0.08)',
                outline: chosen ? '2px solid rgb(var(--accent))' : 'none',
                outlineOffset: '3px',
                // Straight while it is being handled, tilted when it is left
                // alone: precise to place, and paper-like at rest.
                transform: `rotate(${chosen || busy ? 0 : tiltOf(item.id)}deg)`,
                transition: 'transform 180ms ease, box-shadow 180ms ease',
                cursor: 'grab',
              }}
            >
              {item.id === editingId ? (
                <textarea
                  autoFocus
                  value={item.text}
                  aria-label="Sticky note text"
                  maxLength={2000}
                  onChange={(event) => update(item.id, { text: event.target.value })}
                  onBlur={() => setEditingId(null)}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="h-full w-full resize-none border-0 bg-transparent p-3 text-sm
                             leading-snug outline-none"
                  style={{
                    color: color.ink,
                    fontFamily: fontStack(item.font),
                    fontSize: fontScale(item.font) === 1 ? undefined : `${fontScale(item.font)}em`,
                  }}
                />
              ) : (
                <p
                  className="h-full w-full overflow-hidden whitespace-pre-wrap break-words p-3
                             text-sm leading-snug"
                  style={{
                    color: color.ink,
                    fontFamily: fontStack(item.font),
                    fontSize: fontScale(item.font) === 1 ? undefined : `${fontScale(item.font)}em`,
                  }}
                >
                  {item.text || <span className="opacity-50">Double-click to write</span>}
                </p>
              )}

              {chosen && (
                <button
                  type="button"
                  aria-label="Resize"
                  onPointerDown={(event) => startGesture(event, item, 'resize')}
                  onPointerMove={onPointerMove}
                  onPointerUp={endGesture}
                  onPointerCancel={endGesture}
                  className="absolute -bottom-1.5 -right-1.5 h-4 w-4 rounded-full border-2
                             border-card bg-accent"
                  style={{ cursor: 'nwse-resize' }}
                />
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
