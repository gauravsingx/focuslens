/** Shapes returned by the /insights endpoints. */

export type RangeKey = '7d' | '4w' | '3m'

export interface StatCard {
  key: string
  label: string
  value: string
  numeric: number | null
  change_label: string | null
  change_direction: 'up' | 'down' | 'flat' | null
  note: string | null
}

export interface InsightsSummary {
  range_label: string
  cards: StatCard[]
}

export interface HeatmapCell {
  weekday: number
  hour: number
  score: number | null
  session_count: number
}

export interface HeatmapResponse {
  headline: string
  hours: number[]
  weekdays: string[]
  cells: HeatmapCell[]
  best_window: string | null
}

export interface EstimateBar {
  project_id: string | null
  project_name: string
  project_color: string
  ratio: number
  planned_minutes: number
  actual_minutes: number
  task_count: number
}

export interface EstimatesResponse {
  headline: string
  bars: EstimateBar[]
}

export interface DistractionBar {
  distraction: string
  label: string
  count: number
  share: number
}

export interface DistractionsResponse {
  headline: string
  bars: DistractionBar[]
  total_sessions: number
}

export interface SoundBar {
  sound: string
  label: string
  average_quality: number
  session_count: number
}

export interface SoundsResponse {
  headline: string
  bars: SoundBar[]
}
