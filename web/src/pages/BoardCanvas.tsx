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
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Circle,
  Copy,
  Hand,
  Maximize,
  MousePointer2,
  Minus,
  Plus,
  Play,
  Redo2,
  Square,
  SquareCheckBig,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  FileText,
  Unlink,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { apiRequest } from '@/lib/api'
import { BOARD_COLORS, boardColor } from '@/lib/boardColors'
import { FONTS, fontScale, fontStack } from '@/lib/fonts'
import { SendToNoteDialog } from '@/components/SendToNoteDialog'
import { useFocus } from '@/lib/focusContext'
import type {
  Board,
  BoardItem,
  BoardItemKind,
  LinkedNote,
  LinkedTask,
  Task,
} from '@/lib/types'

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

  // Progress for every linked note, fetched for the whole board at once
  // rather than per note.
  const linkedQuery = useQuery({
    queryKey: ['board-linked-tasks', boardId],
    queryFn: () => apiRequest<LinkedTask[]>(`/boards/${boardId}/linked-tasks`),
    enabled: Boolean(boardId),
  })

  const linkedByTaskId = useMemo(() => {
    const map = new Map<string, LinkedTask>()
    for (const task of linkedQuery.data ?? []) map.set(task.id, task)
    return map
  }, [linkedQuery.data])

  // The notes any sticky has been saved into. Fetched for the board at once,
  // like the tasks, and used only to confirm the note still exists -- a note
  // deleted from the Notes page should not leave a dead link on the canvas.
  // The sticky the "Send to a note" dialog is open for, held by id rather
  // than read off the selection: the dialog is a modal, and a click inside it
  // must not depend on the canvas behind it keeping anything selected.
  const [sendingItemId, setSendingItemId] = useState<string | null>(null)

  const linkedNotesQuery = useQuery({
    queryKey: ['board-linked-notes', boardId],
    queryFn: () => apiRequest<LinkedNote[]>(`/boards/${boardId}/linked-notes`),
    enabled: Boolean(boardId),
  })

  const linkedByNoteId = useMemo(() => {
    const map = new Map<string, LinkedNote>()
    for (const note of linkedNotesQuery.data ?? []) map.set(note.id, note)
    return map
  }, [linkedNotesQuery.data])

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

  // What the canvas holds right now, for the debounced save to read when it
  // finally fires. It must not send the snapshot it was handed: a link written
  // by the server in the meantime -- Make task, Save to Notes -- lands in state
  // without going through queueSave, and an older snapshot would wipe it back
  // off the board. Whoever queued the save wanted the canvas saved, not that
  // particular version of it.
  const itemsRef = useRef(items)
  useEffect(() => {
    itemsRef.current = items
  }, [items])

  const queueSave = useCallback(() => {
    setSaving(true)
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      save.mutate({ items: itemsRef.current })
    }, SAVE_AFTER_MS)
  }, [save])

  /** Drop a save that has not been sent yet.
   *
   *  Used before asking the server to write a link. Selecting a sticky ends a
   *  move gesture, which queues a save of the canvas as it was; left alone it
   *  would fire while the link request is still in the air and send a document
   *  that predates the link, putting the board straight back to how it was.
   */
  const cancelQueuedSave = useCallback(() => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = null
  }, [])

  /** Mirror a link the server has just written onto the local canvas.
   *
   *  The board on the server already has it, but a save is queued anyway: a
   *  PATCH that was already in flight when the link was written would have
   *  overwritten it, and this puts it back.
   */
  const recordLink = useCallback(
    (itemId: string, field: 'task_id' | 'note_id', id: string) => {
      setItems((current) => {
        const next = current.map((item) =>
          item.id === itemId ? { ...item, [field]: id } : item,
        )
        itemsRef.current = next
        return next
      })
      queueSave()
    },
    [queueSave],
  )

  const { startFocusOn, activeTaskId } = useFocus()

  // A finished session changes focused minutes and often the task's status,
  // so refresh the badges the moment the timer lets go of a task. Coming back
  // to the board refetches too: TanStack Query revalidates on window focus.
  const previousActive = useRef<string | null>(activeTaskId)
  useEffect(() => {
    if (previousActive.current && !activeTaskId) {
      void queryClient.invalidateQueries({ queryKey: ['board-linked-tasks', boardId] })
    }
    previousActive.current = activeTaskId
  }, [activeTaskId, boardId, queryClient])

  const makeTask = useMutation({
    mutationFn: (itemId: string) =>
      apiRequest<LinkedTask>(`/boards/${boardId}/items/${itemId}/task`, { method: 'POST' }),
    onMutate: cancelQueuedSave,
    onSuccess: (task, itemId) => {
      // The server wrote the link onto the board document; mirror it here so
      // the badge appears at once instead of after the next refetch.
      recordLink(itemId, 'task_id', task.id)
      void queryClient.invalidateQueries({ queryKey: ['board-linked-tasks', boardId] })
      void queryClient.invalidateQueries({ queryKey: ['tasks'] })
      void queryClient.invalidateQueries({ queryKey: ['today'] })
      // A #tag on the note can have created a project that the sidebar and
      // the project pickers have never heard of.
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })

  /** Save a sticky into Notes, where it can be written properly.
   *
   *  The other half of "Make task": that one is for work to do, this is for
   *  thinking worth keeping. A sticky can be both, so this never clears the
   *  task link, and the note it creates is a real note from then on.
   */
  const sendToNote = useMutation({
    mutationFn: ({ itemId, noteId }: { itemId: string; noteId: string | null }) =>
      apiRequest<LinkedNote>(`/boards/${boardId}/items/${itemId}/note`, {
        method: 'POST',
        body: { note_id: noteId },
      }),
    onMutate: cancelQueuedSave,
    onSuccess: (note, { itemId }) => {
      setSendingItemId(null)
      recordLink(itemId, 'note_id', note.id)
      void queryClient.invalidateQueries({ queryKey: ['board-linked-notes', boardId] })
      void queryClient.invalidateQueries({ queryKey: ['notes'] })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })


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
      queueSave()
    },
    [items, queueSave],
  )

  /** Unlink a note from its task, which is how "Make task" is undone.
   *
   *  The task itself is left alone on purpose: once it exists it is real work
   *  with real sessions against it, and deleting it because a board changed
   *  would throw that away. It goes through commit(), so Ctrl-Z relinks it.
   */
  const unlinkItem = useCallback(
    (itemId: string) => {
      commit(items.map((item) => (item.id === itemId ? { ...item, task_id: null } : item)))
    },
    [commit, items],
  )

  /** Unlink a sticky from its note, which is how "Save to Notes" is undone.
   *
   *  The note survives, for the same reason the task does: it is the user's
   *  writing, and a board changing its mind is no reason to delete it. Saving
   *  again afterwards makes a second note rather than finding the first.
   */
  const unlinkNote = useCallback(
    (itemId: string) => {
      commit(items.map((item) => (item.id === itemId ? { ...item, note_id: null } : item)))
    },
    [commit, items],
  )

  const undo = useCallback(() => {
    const previous = past.current.pop()
    if (!previous) return
    future.current = [items, ...future.current.slice(0, 49)]
    setItems(previous)
    queueSave()
    setHistoryTick((n) => n + 1)
  }, [items, queueSave])

  const redo = useCallback(() => {
    const [next, ...rest] = future.current
    if (!next) return
    past.current = [...past.current, items]
    future.current = rest
    setItems(next)
    queueSave()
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

  /** The task behind the selected note, if it has one and the server knows it. */
  const selectedLink = selected?.task_id
    ? (linkedByTaskId.get(selected.task_id) ?? null)
    : null

  const sendingItem = items.find((item) => item.id === sendingItemId) ?? null

  /** The note behind the selected sticky, if it has one that still exists. */
  const selectedNote = selected?.note_id
    ? (linkedByNoteId.get(selected.note_id) ?? null)
    : null

  /** Hand a linked note to the existing timer.
   *
   *  The panel only reads the id and the title off the task, so the rest is
   *  filled from what the board already knows rather than fetching the whole
   *  record back. Nothing here starts a second timer: it opens the one panel
   *  the app has, pre-loaded with this task.
   */
  const startFocusOnLinked = useCallback(
    (link: LinkedTask) => {
      const task: Task = {
        id: link.id,
        title: link.title,
        estimate_minutes: link.estimate_minutes,
        status: link.status,
        due_date: null,
        completed_at: null,
        created_at: new Date().toISOString(),
        project: null,
      }
      startFocusOn(task)
    },
    [startFocusOn],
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

  /** The empty state's one button: a note in the middle of the view, ready to
   *  type into, without having to find the right tool first. */
  function addFirstNote() {
    const rect = surfaceRef.current?.getBoundingClientRect()
    // toBoard works in viewport coordinates, so the centre of the surface has
    // to be expressed that way rather than as an offset within it.
    const middle = rect
      ? toBoard(rect.left + rect.width / 2, rect.top + rect.height / 2)
      : { x: 0, y: 0 }
    addItem('note', middle)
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
      queueSave()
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
                linked={item.task_id ? (linkedByTaskId.get(item.task_id) ?? null) : null}
                linkedNote={item.note_id ? (linkedByNoteId.get(item.note_id) ?? null) : null}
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
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6
                          text-center">
            <p className="text-sm text-ink-muted">
              Nothing here yet. Add a note, or pick a tool above and click the canvas.
            </p>
            <button type="button" className="fl-btn-secondary" onClick={addFirstNote}>
              <StickyNote className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Add your first sticky note
            </button>
          </div>
        )}

        {/* the selected item's own toolbar */}
        {selected && (
          <div
            // This toolbar lives inside the canvas surface, so without this the
            // pointerdown bubbles to the surface, which clears the selection and
            // unmounts the toolbar before the click can land on a button.
            onPointerDown={(event) => event.stopPropagation()}
            // Scrolls sideways rather than wrapping: a second row grows down
            // over the very note the buttons act on, which on a phone hid it
            // completely. One row that can be swiped keeps the note visible.
            className="absolute left-1/2 top-3 z-20 flex max-w-[calc(100%-1.5rem)]
                       -translate-x-1/2 flex-nowrap items-center gap-1 overflow-x-auto
                       rounded-full border border-line bg-card px-2 py-1.5 shadow-popover"
          >
            {BOARD_COLORS.map((color) => (
              <button
                key={color.key}
                type="button"
                title={color.label}
                aria-label={`${color.label} colour`}
                aria-pressed={selected.color === color.key}
                onClick={() => updateItem(selected.id, { color: color.key })}
                className={`h-6 w-6 flex-none rounded-full border transition-transform
                            hover:scale-110 ${
                              selected.color === color.key
                                ? 'ring-2 ring-accent ring-offset-1 ring-offset-card'
                                : ''
                            }`}
                style={{ background: color.fill, borderColor: color.border }}
              />
            ))}
            {selected.kind !== 'rect' && selected.kind !== 'ellipse' && (
              <>
                <span className="mx-1 h-5 w-px flex-none bg-line" aria-hidden="true" />
                {FONTS.map((font) => (
                  <button
                    key={font.key}
                    type="button"
                    title={font.label}
                    aria-label={`${font.label} typeface`}
                    aria-pressed={(selected.font ?? 'sans') === font.key}
                    onClick={() => updateItem(selected.id, { font: font.key })}
                    style={{ fontFamily: font.stack }}
                    className={`flex h-8 w-8 flex-none items-center justify-center rounded-full
                                text-sm leading-none transition-colors ${
                                  (selected.font ?? 'sans') === font.key
                                    ? 'bg-accent-wash text-accent-text'
                                    : 'text-ink-muted hover:bg-page'
                                }`}
                  >
                    {font.sample}
                  </button>
                ))}
              </>
            )}

            {selected.kind === 'note' && (
              <>
                <span className="mx-1 h-5 w-px flex-none bg-line" aria-hidden="true" />
                {selectedLink ? (
                  <>
                    <button
                      type="button"
                      onClick={() => startFocusOnLinked(selectedLink)}
                      className="flex min-h-touch flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-2.5
                                 text-xs font-semibold text-accent-text
                                 transition-colors hover:bg-accent-wash"
                    >
                      <Play className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                      Start focus
                    </button>
                    <IconButton
                      icon={Unlink}
                      label="Unlink from task"
                      onClick={() => unlinkItem(selected.id)}
                    />
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={makeTask.isPending || !selected.text.trim()}
                    onClick={() => makeTask.mutate(selected.id)}
                    className="flex min-h-touch flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-2.5
                               text-xs font-semibold text-accent-text transition-colors
                               hover:bg-accent-wash disabled:opacity-40"
                  >
                    <SquareCheckBig className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                    {makeTask.isPending ? 'Making…' : 'Make task'}
                  </button>
                )}

                <span className="mx-1 h-5 w-px flex-none bg-line" aria-hidden="true" />
                {selectedNote ? (
                  <>
                    <Link
                      to={`/notes?note=${selectedNote.id}`}
                      className="flex min-h-touch flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-2.5
                                 text-xs font-semibold text-accent-text
                                 transition-colors hover:bg-accent-wash"
                    >
                      <FileText className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                      Open note
                    </Link>
                    <IconButton
                      icon={Unlink}
                      label="Unlink from note"
                      onClick={() => unlinkNote(selected.id)}
                    />
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!selected.text.trim()}
                    onClick={() => setSendingItemId(selected.id)}
                    className="flex min-h-touch flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-2.5
                               text-xs font-semibold text-accent-text transition-colors
                               hover:bg-accent-wash disabled:opacity-40"
                  >
                    <FileText className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                    Send to a note
                  </button>
                )}
              </>
            )}

            <span className="mx-1 h-5 w-px flex-none bg-line" aria-hidden="true" />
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

      {/* Outside the canvas surface on purpose: a pointerdown anywhere inside
          it clears the selection, which would pull this modal out from under
          the click that was meant for it. */}
      {sendingItem && (
        <SendToNoteDialog
          preview={sendingItem.text}
          pending={sendToNote.isPending}
          onClose={() => setSendingItemId(null)}
          onSend={(noteId) => sendToNote.mutate({ itemId: sendingItem.id, noteId })}
        />
      )}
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
  linked,
  linkedNote,
  selected,
  editing,
  onPointerDown,
  onStartEditing,
  onStopEditing,
  onChangeText,
  onResizePointerDown,
}: {
  item: BoardItem
  /** The task this note became, once the server has told us about it. */
  linked: LinkedTask | null
  /** The note this sticky was saved into, if the server still has it. */
  linkedNote: LinkedNote | null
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
  const done = linked?.status === 'done'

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

  // The face the item is written in. Marker is drawn much smaller than the
  // others at the same size, so it is scaled up to sit level with them.
  const textStyle = {
    fontFamily: fontStack(item.font),
    fontSize: fontScale(item.font) === 1 ? undefined : `${fontScale(item.font)}em`,
  }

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
        // A finished note stays on the board but stops competing for
        // attention. Selecting it brings it back to full strength so it can
        // still be read and edited.
        opacity: done && !selected ? 0.5 : 1,
        transition: 'opacity 150ms ease',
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
            style={{ ...textStyle, color: item.kind === 'text' ? 'rgb(var(--ink))' : color.ink }}
          />
        ) : (
          <p
            className={`h-full w-full overflow-hidden whitespace-pre-wrap break-words p-2.5 ${
              item.kind === 'text' ? 'text-[17px] font-semibold' : 'text-sm'
            }`}
            style={{ ...textStyle, color: item.kind === 'text' ? 'rgb(var(--ink))' : color.ink }}
          >
            {item.text || (
              <span className="opacity-50">
                {item.kind === 'text' ? 'Double-click to write' : 'Double-click to write'}
              </span>
            )}
          </p>
        ))}

      {(linked || linkedNote) && (
        <div
          // Pinned to the foot of the note so it never covers the text, and
          // kept out of the drag gesture's way: it is a label, not a control.
          className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex flex-wrap
                     items-center gap-1"
          style={{ color: color.ink }}
        >
          {done && (
            <Check
              className="h-3.5 w-3.5 flex-none"
              strokeWidth={3}
              aria-hidden="true"
            />
          )}
          {linked?.project_name && <NoteTag>{linked.project_name}</NoteTag>}
          {linked &&
            (linked.focused_minutes > 0 ? (
              <NoteTag>{formatMinutes(linked.focused_minutes)} focused</NoteTag>
            ) : (
              linked.estimate_minutes !== null && (
                <NoteTag>{formatMinutes(linked.estimate_minutes)}</NoteTag>
              )
            ))}
          {/* An icon rather than a word: a sticky has little room, and the
              toolbar says "Open note" in full once the sticky is selected. */}
          {linkedNote && (
            <FileText className="h-3.5 w-3.5 flex-none" strokeWidth={2} aria-hidden="true" />
          )}
          <span className="sr-only">
            {linked ? (done ? 'Task done.' : 'Linked to a task.') : ''}
            {linked && linked.focused_minutes > 0
              ? ` ${linked.focused_minutes} minutes focused.`
              : ''}
            {linkedNote ? ' Saved to Notes.' : ''}
          </span>
        </div>
      )}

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


/** A small pill on a linked note. It borrows the note's own ink and sits on a
 *  translucent white wash, so it reads on every sticky colour without needing
 *  a palette of its own. */
function NoteTag({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-white/65 px-1.5 py-px text-[10px] font-semibold leading-4">
      {children}
    </span>
  )
}

/** 45 -> "45m", 90 -> "1h 30m". Minutes are what the app counts in. */
function formatMinutes(total: number): string {
  if (total < 60) return `${total}m`
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}
