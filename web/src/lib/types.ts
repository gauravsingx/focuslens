/** Shapes returned by the FocusLens API. Kept in one place so screens agree. */

export type TaskStatus = 'not_started' | 'in_progress' | 'done'
export type SessionMode = 'pomodoro' | 'countdown' | 'flow'
export type SessionStatus = 'active' | 'paused' | 'completed' | 'stopped'
export type FinishedAnswer = 'yes' | 'partly' | 'no'
export type Distraction = 'nothing' | 'phone' | 'people' | 'noise' | 'tiredness'
export type SoundKey = 'off' | 'rain' | 'brown_noise' | 'lofi' | 'waves' | 'cafe'

export interface User {
  id: string
  email: string
  name: string
  timezone: string
  default_focus_minutes: number
  default_break_minutes: number
  default_long_break_minutes: number
  default_sound: SoundKey
  is_demo: boolean
  created_at: string
}

export interface Project {
  id: string
  name: string
  color: string
  archived: boolean
}

/** A sticky note pinned onto a note: the same square that was on the board,
 *  with its own place and size inside the note's surface. */
export interface NoteItem {
  id: string
  x: number
  y: number
  width: number
  height: number
  text: string
  color: string
  font: string
  z: number
}

export interface Note {
  id: string
  title: string
  body: string
  pinned: boolean
  /** A key from fonts.ts; unknown values fall back to 'sans'. */
  font: string
  /** Sticky notes pinned onto this note. */
  items: NoteItem[]
  /** A key from noteThemes.ts; unknown values fall back to 'plain'. */
  theme: string
  created_at: string
  updated_at: string
  project: Project | null
}

export interface Task {
  id: string
  title: string
  estimate_minutes: number | null
  status: TaskStatus
  due_date: string | null
  completed_at: string | null
  created_at: string
  project: Project | null
  /** Set when the task was written on a board rather than in the quick-add box. */
  source_board_id?: string | null
  source_item_id?: string | null
}

export interface TodaySummary {
  due_today: number
  overdue: number
  in_progress: number
  done_today: number
  focus_minutes_today: number
  focus_label: string
}

/** One day of the current week, for the focus strip on Today. */
export interface FocusDay {
  date: string
  /** Monday is 1. */
  weekday: number
  initial: string
  minutes: number
  is_today: boolean
}

export interface RealityCheck {
  over_capacity: boolean
  planned_minutes: number
  capacity_minutes: number
  weekday_name: string
  message: string | null
  suggested_task_ids: string[]
}

export interface TodaySection {
  key: 'today' | 'in_progress' | 'upcoming'
  title: string
  count: number
  tasks: Task[]
}

export interface TodayResponse {
  date: string
  greeting: string
  name: string
  summary: TodaySummary
  focus_week: FocusDay[]
  sections: TodaySection[]
  reality_check: RealityCheck
  active_task_id: string | null
}

export interface FocusSessionView {
  id: string
  task_id: string | null
  task_title: string | null
  mode: SessionMode
  status: SessionStatus
  planned_minutes: number | null
  /** Server-authoritative start instant, in UTC ISO form. */
  started_at: string
  ended_at: string | null
  actual_minutes: number | null
  sound: SoundKey
  session_index: number
  paused_seconds: number
  paused_at: string | null
  extended_minutes: number
  /** Seconds left right now, as the server sees it. Null in flow mode. */
  remaining_seconds: number | null
  elapsed_seconds: number
  needs_check_in: boolean
}

// ---------------------------------------------------------------------------
// Break reminders
// ---------------------------------------------------------------------------

export interface Reminder {
  id: string
  /** 'water' | 'stretch' | 'eyes' | 'outside' | 'posture' | 'custom-…' */
  key: string
  label: string
  every_minutes: number
  break_seconds: number
  enabled: boolean
  sort_order: number
  /** Seconds until it is next due; negative when overdue. */
  due_in_seconds: number
  due_at: string
}

export interface RemindersState {
  enabled: boolean
  paused_until: string | null
  paused: boolean
  reminders: Reminder[]
}

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------

export type BoardItemKind = 'note' | 'text' | 'rect' | 'ellipse'

export interface BoardItem {
  id: string
  kind: BoardItemKind
  /** Board-space coordinates, so pan and zoom stay client-side. */
  x: number
  y: number
  width: number
  height: number
  text: string
  /** A key from lib/boardColors.ts. */
  color: string
  z: number
  /** The task this sticky note was turned into, if any. */
  task_id?: string | null
  /** The note this sticky note was last sent to, if any. */
  note_id?: string | null
  /** A key from lib/fonts.ts; unknown values fall back to 'sans'. */
  font?: string
}

/** What the board needs to draw on a linked note: a badge and a tick.
 *
 *  Deliberately smaller than Task — the canvas asks for every linked note on
 *  the board at once, and it only renders progress, not a task record.
 */
export interface LinkedTask {
  id: string
  title: string
  status: TaskStatus
  estimate_minutes: number | null
  project_name: string | null
  /** Minutes actually focused on this task, across every finished session. */
  focused_minutes: number
}

/** What the board needs to show that a sticky's thinking has a home. */
export interface LinkedNote {
  id: string
  title: string
  project_name: string | null
}

export interface BoardSummary {
  id: string
  name: string
  item_count: number
  created_at: string
  updated_at: string
}

export interface Board {
  id: string
  name: string
  items: BoardItem[]
  created_at: string
  updated_at: string
}
