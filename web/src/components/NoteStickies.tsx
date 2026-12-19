/**
 * The sticky notes pinned onto a note.
 *
 * A sticky sent over from a board arrives whole -- its words, its colour, its
 * typeface, the size it was given -- and here it can be dragged anywhere on
 * the note and resized. The layer floats over the writing area but does not
 * swallow clicks: only the stickies themselves take the pointer, so clicking
 * the empty space still puts the caret in the text underneath.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Trash2 } from 'lucide-react'

import { BOARD_COLORS, boardColor } from '@/lib/boardColors'
import { FONTS, fontScale, fontStack } from '@/lib/fonts'
import type { NoteItem } from '@/lib/types'

const MIN_SIZE = 80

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
  onChange,
}: {
  items: NoteItem[]
  onChange: (next: NoteItem[]) => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)

  const selected = items.find((item) => item.id === selectedId) ?? null

  // The toolbar is anchored to the sticky, so near the right-hand edge it
  // would hang off the note and be clipped. Both widths are measured rather
  // than guessed: the bar's own width depends on the font the labels use.
  const barRef = useRef<HTMLDivElement>(null)
  const [bounds, setBounds] = useState({ bar: 0, surface: 0 })
  useLayoutEffect(() => {
    setBounds({
      bar: barRef.current?.offsetWidth ?? 0,
      surface: surfaceRef.current?.getBoundingClientRect().width ?? 0,
    })
  }, [selectedId])

  // A sticky that has been deleted, or a note that has been switched away
  // from, must not leave a toolbar hanging over nothing.
  useEffect(() => {
    if (selectedId && !items.some((item) => item.id === selectedId)) setSelectedId(null)
  }, [items, selectedId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setEditingId(null)
        setSelectedId(null)
      }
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

  /** Keep a sticky inside the note, so it can never be dragged out of reach. */
  const clamp = useCallback((x: number, y: number, w: number, h: number) => {
    const rect = surfaceRef.current?.getBoundingClientRect()
    if (!rect) return { x, y }
    return {
      x: Math.min(Math.max(x, 0), Math.max(rect.width - w, 0)),
      y: Math.min(Math.max(y, 0), Math.max(rect.height - h, 0)),
    }
  }, [])

  function startGesture(
    event: ReactPointerEvent,
    item: NoteItem,
    type: 'move' | 'resize',
  ) {
    event.preventDefault()
    event.stopPropagation()
    setSelectedId(item.id)
    if (type === 'move' && editingId === item.id) return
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
      const next = clamp(active.originX + dx, active.originY + dy, active.originW, active.originH)
      update(active.id, next)
    } else {
      // Bounded by the note's own edges, not just by a minimum: a sticky
      // grown past the right-hand side would simply be cut off by the layer.
      const rect = surfaceRef.current?.getBoundingClientRect()
      const maxW = rect ? rect.width - active.originX : Infinity
      const maxH = rect ? rect.height - active.originY : Infinity
      update(active.id, {
        width: Math.min(Math.max(MIN_SIZE, active.originW + dx), maxW),
        height: Math.min(Math.max(MIN_SIZE, active.originH + dy), maxH),
      })
    }
  }

  function endGesture() {
    gesture.current = null
  }

  const topZ = items.reduce((highest, item) => Math.max(highest, item.z), 0)

  return (
    <div
      ref={surfaceRef}
      // Nothing here takes the pointer by default: the writing area sits
      // underneath and has to stay clickable.
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {selected && (
        <div
          // Anchored to the sticky rather than to the top of the note: a bar
          // pinned up there covers the first line of the writing, which is
          // usually the line you are looking at.
          className="pointer-events-auto absolute z-[60] flex max-w-full flex-nowrap
                     items-center gap-1 overflow-x-auto rounded-full border border-line
                     bg-card px-2 py-1.5 shadow-popover"
          ref={barRef}
          style={{
            left: Math.min(
              Math.max(0, selected.x),
              Math.max(0, bounds.surface - bounds.bar),
            ),
            // Above it when there is room, below it when the sticky is at the
            // very top of the note.
            top: selected.y >= 56 ? selected.y - 52 : selected.y + selected.height + 8,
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
        const editing = item.id === editingId
        return (
          <div
            key={item.id}
            role="group"
            aria-label={`Sticky note${item.text ? `: ${item.text}` : ''}`}
            onPointerDown={(event) => startGesture(event, item, 'move')}
            onPointerMove={onPointerMove}
            onPointerUp={endGesture}
            onPointerCancel={endGesture}
            onDoubleClick={() => {
              setEditingId(item.id)
              update(item.id, { z: topZ + 1 })
            }}
            className="pointer-events-auto absolute rounded-[10px] select-none"
            style={{
              left: item.x,
              top: item.y,
              width: item.width,
              height: item.height,
              zIndex: item.z,
              background: color.fill,
              border: `1px solid ${color.border}`,
              color: color.ink,
              boxShadow: '0 2px 6px rgb(0 0 0 / 0.12)',
              outline: chosen ? '2px solid rgb(var(--accent))' : 'none',
              outlineOffset: '2px',
              cursor: 'move',
            }}
          >
            {editing ? (
              <textarea
                autoFocus
                value={item.text}
                aria-label="Sticky note text"
                maxLength={2000}
                onChange={(event) => update(item.id, { text: event.target.value })}
                onBlur={() => setEditingId(null)}
                onPointerDown={(event) => event.stopPropagation()}
                className="h-full w-full resize-none border-0 bg-transparent p-2.5 text-sm
                           outline-none"
                style={{
                  color: color.ink,
                  fontFamily: fontStack(item.font),
                  fontSize: fontScale(item.font) === 1 ? undefined : `${fontScale(item.font)}em`,
                }}
              />
            ) : (
              <p
                className="h-full w-full overflow-hidden whitespace-pre-wrap break-words p-2.5
                           text-sm"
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
  )
}
