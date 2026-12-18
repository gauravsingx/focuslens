/** The board canvas: sticky notes, text and shapes on an infinite surface.
 *
 * How it is put together:
 *  - Items are stored in *board space*. The view keeps a pan offset and a
 *    zoom, and the only place the two meet is `toBoard()`. That way an item's
 *    saved position never depends on the screen it was placed on.
 *  - The whole document is saved on a debounce rather than per-gesture, so
 *    dragging a note is not a hundred requests.
 *  - Undo is a stack of past item-arrays. A canvas small enough to cap at 300
 *    items is small enough to snapshot, which is far less error-prone than
 *    inverting every edit.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Circle,
  Copy,
  Hand,
  Maximize,
  MousePointer2,
  Minus,
  Plus,
  Redo2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { apiRequest } from '@/lib/api'
import { BOARD_COLORS, boardColor } from '@/lib/boardColors'
import type { Board, BoardItem, BoardItemKind } from '@/lib/types'

const SAVE_AFTER_MS = 700
const MIN_ZOOM = 0.25
const MAX_ZOOM = 2.5
const MAX_ITEMS = 300
const MIN_SIZE = 40

type Tool = 'select' | 'pan' | 'note' | 'text' | 'rect' | 'ellipse'

const TOOLS: { key: Tool; icon: LucideIcon; label: string; shortcut: string }[] = [
  { key: 'select', icon: MousePointer2, label: 'Select', shortcut: 'V' },
  { key: 'pan', icon: Hand, label: 'Pan', shortcut: 'H' },
  { key: 'text', icon: Type, label: 'Text', shortcut: 'T' },
  { key: 'note', icon: StickyNote, label: 'Sticky note', shortcut: 'N' },
  { key: 'rect', icon: Square, label: 'Rectangle', shortcut: 'R' },
  { key: 'ellipse', icon: Circle, label: 'Ellipse', shortcut: 'O' },
]

/** Default size per kind, in board units. */
const DEFAULT_SIZE: Record<BoardItemKind, { width: number; height: number }> = {
  note: { width: 200, height: 160 },
  text: { width: 240, height: 56 },
  rect: { width: 220, height: 150 },
  ellipse: { width: 180, height: 180 },
}

function newId(): string {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export default function BoardCanvas() {
  const { boardId = '' } = useParams()
  const queryClient = useQueryClient()
  const surfaceRef = useRef<HTMLDivElement>(null)
  const saveTimer = useRef<number | null>(null)

  const [items, setItems] = useState<BoardItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [tool, setTool] = useState<Tool>('select')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')

  // Undo/redo as snapshots of the whole item list.
  const past = useRef<BoardItem[][]>([])
  const future = useRef<BoardItem[][]>([])
  const [historyTick, setHistoryTick] = useState(0)

  const boardQuery = useQuery({
    queryKey: ['board', boardId],
    queryFn: () => apiRequest<Board>(`/boards/${boardId}`),
    enabled: Boolean(boardId),
  })

  // Load the server's copy once; after that this component owns the canvas.
  useEffect(() => {
    if (boardQuery.data && !loaded) {
      setItems(boardQuery.data.items)
      setName(boardQuery.data.name)
      setLoaded(true)
    }
  }, [boardQuery.data, loaded])

  const save = useMutation({
    mutationFn: (body: { items?: BoardItem[]; name?: string }) =>
      apiRequest<Board>(`/boards/${boardId}`, { method: 'PATCH', body }),
    onSuccess: () => {
      setSaving(false)
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
    },
    onError: () => setSaving(false),
  })

  const queueSave = useCallback(
    (next: BoardItem[]) => {
      setSaving(true)
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        save.mutate({ items: next })
      }, SAVE_AFTER_MS)
    },
    [save],
  )

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  /** Apply a change, remembering the previous state so it can be undone. */
  const commit = useCallback(
    (next: BoardItem[], { history = true }: { history?: boolean } = {}) => {
      if (history) {
        past.current = [...past.current.slice(-49), items]
        future.current = []
        setHistoryTick((n) => n + 1)
      }
      setItems(next)
      queueSave(next)
    },
    [items, queueSave],
  )

  const undo = useCallback(() => {
    const previous = past.current.pop()
    if (!previous) return
    future.current = [items, ...future.current.slice(0, 49)]
    setItems(previous)
    queueSave(previous)
    setHistoryTick((n) => n + 1)
  }, [items, queueSave])

  const redo = useCallback(() => {
    const [next, ...rest] = future.current
    if (!next) return
    past.current = [...past.current, items]
    future.current = rest
    setItems(next)
    queueSave(next)
    setHistoryTick((n) => n + 1)
  }, [items, queueSave])

  /** Screen point -> board point. The one place pan and zoom are undone. */
  const toBoard = useCallback(
    (clientX: number, clientY: number) => {
      const rect = surfaceRef.current?.getBoundingClientRect()
      if (!rect) return { x: 0, y: 0 }
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      }
    },
    [pan, zoom],
  )

  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId],
  )

  const topZ = useMemo(
    () => items.reduce((highest, item) => Math.max(highest, item.z), 0),
    [items],
  )

  function addItem(kind: BoardItemKind, at: { x: number; y: number }) {
    if (items.length >= MAX_ITEMS) return
    const size = DEFAULT_SIZE[kind]
    const item: BoardItem = {
      id: newId(),
      kind,
      // Dropped centred on the pointer, which is where people expect it.
      x: Math.round(at.x - size.width / 2),
      y: Math.round(at.y - size.height / 2),
      width: size.width,
      height: size.height,
      text: '',
      color: kind === 'text' ? 'paper' : 'butter',
      z: topZ + 1,
    }
    commit([...items, item])
    setSelectedId(item.id)
    setTool('select')
    // commit() above already recorded the state before this item existed, so
    // the edit that follows does not need its own snapshot.
    if (kind === 'note' || kind === 'text') setEditingId(item.id)
  }

  /** Begin editing an item's text, remembering the state to undo back to. */
  function startEditing(id: string) {
    past.current = [...past.current.slice(-49), items]
    future.current = []
    setHistoryTick((n) => n + 1)
    setEditingId(id)
  }

  function updateItem(id: string, changes: Partial<BoardItem>, history = true) {
    commit(
      items.map((item) => (item.id === id ? { ...item, ...changes } : item)),
      { history },
    )
  }

  function deleteItem(id: string) {
    commit(items.filter((item) => item.id !== id))
    setSelectedId(null)
    setEditingId(null)
  }

  function duplicateItem(id: string) {
    const source = items.find((item) => item.id === id)
    if (!source || items.length >= MAX_ITEMS) return
    const copy: BoardItem = {
      ...source,
      id: newId(),
      x: source.x + 24,
      y: source.y + 24,
      z: topZ + 1,
    }
    commit([...items, copy])
    setSelectedId(copy.id)
  }

  // ---- pointer gestures on the surface ----

  const gesture = useRef<
    | { type: 'pan'; startX: number; startY: number; originX: number; originY: number }
    | { type: 'move'; id: string; offsetX: number; offsetY: number; moved: boolean }
    | {
        type: 'resize'
        id: string
        startX: number
        startY: number
        width: number
        height: number
      }
    | null
  >(null)

  function onSurfacePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const point = toBoard(event.clientX, event.clientY)

    if (tool !== 'select' && tool !== 'pan') {
      // Stop the browser moving focus to the surface on mousedown, which
      // would blur the new note's textarea the instant it is created.
      event.preventDefault()
      addItem(tool, point)
      return
    }
    // Panning: the hand tool, or a middle-ground where nothing was hit.
    setSelectedId(null)
    setEditingId(null)
    gesture.current = {
      type: 'pan',
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onItemPointerDown(event: ReactPointerEvent<HTMLDivElement>, item: BoardItem) {
    if (event.button !== 0 || tool === 'pan') return
    event.stopPropagation()
    setSelectedId(item.id)
    const point = toBoard(event.clientX, event.clientY)
    gesture.current = {
      type: 'move',
      id: item.id,
      offsetX: point.x - item.x,
      offsetY: point.y - item.y,
      moved: false,
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function onResizePointerDown(event: ReactPointerEvent<HTMLButtonElement>, item: BoardItem) {
    event.stopPropagation()
    gesture.current = {
      type: 'resize',
      id: item.id,
      startX: event.clientX,
      startY: event.clientY,
      width: item.width,
      height: item.height,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: ReactPointerEvent) {
    const active = gesture.current
    if (!active) return

    if (active.type === 'pan') {
      setPan({
        x: active.originX + (event.clientX - active.startX),
        y: active.originY + (event.clientY - active.startY),
      })
    } else if (active.type === 'move') {
      const point = toBoard(event.clientX, event.clientY)
      active.moved = true
      // While dragging, update without writing history on every frame.
      setItems((current) =>
        current.map((item) =>
          item.id === active.id
            ? {
                ...item,
                x: Math.round(point.x - active.offsetX),
                y: Math.round(point.y - active.offsetY),
              }
            : item,
        ),
      )
    } else if (active.type === 'resize') {
      const dx = (event.clientX - active.startX) / zoom
      const dy = (event.clientY - active.startY) / zoom
      setItems((current) =>
        current.map((item) =>
          item.id === active.id
            ? {
                ...item,
                width: Math.max(MIN_SIZE, Math.round(active.width + dx)),
                height: Math.max(MIN_SIZE, Math.round(active.height + dy)),
              }
            : item,
        ),
      )
    }
  }

  function onPointerUp() {
    const active = gesture.current
    gesture.current = null
    if (!active) return
    // One history entry per gesture, written when the gesture ends.
    if (active.type === 'move' || active.type === 'resize') {
      past.current = [...past.current.slice(-49), items]
      future.current = []
      setHistoryTick((n) => n + 1)
      setItems((current) => {
        queueSave(current)
        return current
      })
    }
  }

  // ---- keyboard ----

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      const typing =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      if (typing) return

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
        event.preventDefault()
        deleteItem(selectedId)
        return
      }
      if (event.key === 'Escape') {
        setSelectedId(null)
        setEditingId(null)
        setTool('select')
        return
      }
      const match = TOOLS.find((t) => t.shortcut.toLowerCase() === event.key.toLowerCase())
      if (match) setTool(match.key)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [redo, undo, selectedId, items]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Fit every item on screen, or return to 100% on an empty board. */
  function fitToView() {
    const rect = surfaceRef.current?.getBoundingClientRect()
    if (!rect || items.length === 0) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
      return
    }
    const minX = Math.min(...items.map((i) => i.x))
    const minY = Math.min(...items.map((i) => i.y))
    const maxX = Math.max(...items.map((i) => i.x + i.width))
    const maxY = Math.max(...items.map((i) => i.y + i.height))
    const padding = 80
    const scale = Math.min(
      (rect.width - padding) / Math.max(1, maxX - minX),
      (rect.height - padding) / Math.max(1, maxY - minY),
    )
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale))
    setZoom(next)
    setPan({
      x: rect.width / 2 - ((minX + maxX) / 2) * next,
      y: rect.height / 2 - ((minY + maxY) / 2) * next,
    })
  }

  if (boardQuery.isError) {
    return (
      <p className="p-6 text-sm text-overdue-fg">
        Could not open that board. It may have been deleted.
      </p>
    )
  }

  const canUndo = past.current.length > 0
  const canRedo = future.current.length > 0
  void historyTick // re-render when the stacks change

  return (
    <div className="flex h-[calc(100vh-57px)] flex-col">
      {/* ---- the bar above the canvas ---- */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-page px-3 py-2">
        <Link
          to="/boards"
          className="flex min-h-touch items-center gap-1.5 rounded-control px-2 text-sm
                     text-ink-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Boards
        </Link>

        <input
          value={name}
          aria-label="Board name"
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => {
            const trimmed = name.trim()
            if (trimmed && trimmed !== boardQuery.data?.name) save.mutate({ name: trimmed })
            else if (!trimmed) setName(boardQuery.data?.name ?? 'Untitled board')
          }}
          className="min-w-0 max-w-[220px] flex-1 rounded-control border border-transparent
                     bg-transparent px-2 py-1 text-sm font-semibold text-ink outline-none
                     transition-colors hover:border-line focus-visible:border-accent"
        />

        {/* tools */}
        <div
          role="radiogroup"
          aria-label="Tool"
          className="flex items-center gap-0.5 rounded-control border border-line bg-card p-1"
        >
          {TOOLS.map(({ key, icon: Icon, label, shortcut }) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={tool === key}
              title={`${label} (${shortcut})`}
              aria-label={label}
              onClick={() => setTool(key)}
              className={`flex h-9 w-9 items-center justify-center rounded-[10px]
                          transition-colors ${
                            tool === key
                              ? 'bg-accent-wash text-accent'
                              : 'text-ink-muted hover:bg-hover hover:text-ink'
                          }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <IconButton icon={Undo2} label="Undo" onClick={undo} disabled={!canUndo} />
          <IconButton icon={Redo2} label="Redo" onClick={redo} disabled={!canRedo} />
          <IconButton
            icon={Minus}
            label="Zoom out"
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 0.1))}
          />
          <span className="w-12 text-center text-xs tabular-nums text-ink-muted">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton
            icon={Plus}
            label="Zoom in"
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 0.1))}
          />
          <IconButton icon={Maximize} label="Fit to view" onClick={fitToView} />
          <span
            className="ml-2 w-16 text-right text-xs text-ink-faint"
            aria-live="polite"
          >
            {saving ? 'Saving…' : 'All saved'}
          </span>
        </div>
      </div>

      {/* ---- the canvas ---- */}
      <div
        ref={surfaceRef}
        onPointerDown={onSurfacePointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`relative flex-1 overflow-hidden bg-well ${
          tool === 'pan' ? 'cursor-grab' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
        }`}
        style={{
          // A dot grid that pans and scales with the content, so the surface
          // reads as one continuous sheet rather than a fixed backdrop.
          backgroundImage: 'radial-gradient(rgb(var(--ink-faint) / 0.35) 1px, transparent 1px)',
          backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        >
          {[...items]
            .sort((a, b) => a.z - b.z)
            .map((item) => (
              <CanvasItem
                key={item.id}
                item={item}
                selected={item.id === selectedId}
                editing={item.id === editingId}
                onPointerDown={(event) => onItemPointerDown(event, item)}
                onStartEditing={() => startEditing(item.id)}
                onStopEditing={() => setEditingId(null)}
                // No history per keystroke: a snapshot is taken when the edit
                // starts, so one undo takes back the whole edit.
                onChangeText={(text) => updateItem(item.id, { text }, false)}
                onResizePointerDown={(event) => onResizePointerDown(event, item)}
              />
            ))}
        </div>

        {items.length === 0 && loaded && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center
                        px-6 text-center text-sm text-ink-muted">
            Pick a tool above, then click the canvas to place something.
          </p>
        )}

        {/* the selected item's own toolbar */}
        {selected && (
          <div
            // This toolbar lives inside the canvas surface, so without this the
            // pointerdown bubbles to the surface, which clears the selection and
            // unmounts the toolbar before the click can land on a button.
            onPointerDown={(event) => event.stopPropagation()}
            className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 flex-wrap items-center
                       gap-1 rounded-full border border-line bg-card px-2 py-1.5 shadow-popover"
          >
            {BOARD_COLORS.map((color) => (
              <button
                key={color.key}
                type="button"
                title={color.label}
                aria-label={`${color.label} colour`}
                aria-pressed={selected.color === color.key}
                onClick={() => updateItem(selected.id, { color: color.key })}
                className={`h-6 w-6 rounded-full border transition-transform
                            hover:scale-110 ${
                              selected.color === color.key
                                ? 'ring-2 ring-accent ring-offset-1 ring-offset-card'
                                : ''
                            }`}
                style={{ background: color.fill, borderColor: color.border }}
              />
            ))}
            <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
            <IconButton
              icon={Copy}
              label="Duplicate"
              onClick={() => duplicateItem(selected.id)}
            />
            <IconButton
              icon={Trash2}
              label="Delete"
              onClick={() => deleteItem(selected.id)}
              danger
            />
          </div>
        )}
      </div>
    </div>
  )
}

function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  danger,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`flex h-9 w-9 items-center justify-center rounded-control transition-colors
                  disabled:cursor-not-allowed disabled:opacity-40 ${
                    danger
                      ? 'text-ink-muted hover:bg-overdue-bg hover:text-overdue-fg'
                      : 'text-ink-muted hover:bg-hover hover:text-ink'
                  }`}
    >
      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
    </button>
  )
}

function CanvasItem({
  item,
  selected,
  editing,
  onPointerDown,
  onStartEditing,
  onStopEditing,
  onChangeText,
  onResizePointerDown,
}: {
  item: BoardItem
  selected: boolean
  editing: boolean
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
  onStartEditing: () => void
  onStopEditing: () => void
  onChangeText: (text: string) => void
  onResizePointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void
}) {
  const color = boardColor(item.color)
  const textual = item.kind === 'note' || item.kind === 'text'
  const textRef = useRef<HTMLTextAreaElement>(null)

  // autoFocus alone is not enough: the pointerdown that created this item is
  // still settling, and the browser's own focus handling lands after it.
  useEffect(() => {
    if (!editing) return
    const frame = requestAnimationFrame(() => {
      const field = textRef.current
      if (!field) return
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
    })
    return () => cancelAnimationFrame(frame)
  }, [editing])

  const shape =
    item.kind === 'ellipse'
      ? 'rounded-full'
      : item.kind === 'text'
        ? 'rounded-[6px]'
        : 'rounded-[10px]'

  return (
    <div
      role="group"
      aria-label={`${item.kind}${item.text ? `: ${item.text}` : ''}`}
      onPointerDown={onPointerDown}
      onDoubleClick={() => textual && onStartEditing()}
      className={`absolute select-none ${shape} ${selected ? 'z-10' : ''}`}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
        zIndex: item.z,
        background: item.kind === 'text' ? 'transparent' : color.fill,
        border:
          item.kind === 'text' ? '1px solid transparent' : `1px solid ${color.border}`,
        color: color.ink,
        boxShadow: item.kind === 'text' ? 'none' : '0 2px 6px rgb(0 0 0 / 0.12)',
        outline: selected ? '2px solid rgb(var(--accent))' : 'none',
        outlineOffset: '2px',
        cursor: 'move',
      }}
    >
      {textual &&
        (editing ? (
          <textarea
            ref={textRef}
            value={item.text}
            aria-label="Item text"
            onChange={(event) => onChangeText(event.target.value)}
            onBlur={onStopEditing}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onStopEditing()
            }}
            maxLength={2000}
            className={`h-full w-full resize-none border-0 bg-transparent p-2.5 outline-none ${
              item.kind === 'text' ? 'text-[17px] font-semibold' : 'text-sm'
            }`}
            style={{ color: item.kind === 'text' ? 'rgb(var(--ink))' : color.ink }}
          />
        ) : (
          <p
            className={`h-full w-full overflow-hidden whitespace-pre-wrap break-words p-2.5 ${
              item.kind === 'text' ? 'text-[17px] font-semibold' : 'text-sm'
            }`}
            style={{ color: item.kind === 'text' ? 'rgb(var(--ink))' : color.ink }}
          >
            {item.text || (
              <span className="opacity-50">
                {item.kind === 'text' ? 'Double-click to write' : 'Double-click to write'}
              </span>
            )}
          </p>
        ))}

      {selected && (
        <button
          type="button"
          aria-label="Resize"
          // Stops the drag-to-move gesture starting underneath the handle.
          onPointerDown={(event) => {
            event.stopPropagation()
            onResizePointerDown(event)
          }}
          className="absolute -bottom-1.5 -right-1.5 h-4 w-4 cursor-nwse-resize rounded-full
                     border-2 border-white bg-accent"
        />
      )}
    </div>
  )
}
