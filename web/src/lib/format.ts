/** Small display helpers shared across screens. */

/** '3h 50m' / '45m' / '0m' -- matches the backend's wording. */
export function formatDuration(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours && rest) return `${hours}h ${rest}m`
  if (hours) return `${hours}h`
  return `${rest}m`
}

/** Seconds as mm:ss, or h:mm:ss once it passes an hour. */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

/** Parse a 'YYYY-MM-DD' date without letting the local timezone shift it. */
export function parseDateOnly(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** 'Today', 'Tomorrow', 'Yesterday', or '18 Dec'. */
export function formatDateLabel(dueDate: string, todayIso: string): string {
  const due = parseDateOnly(dueDate)
  const today = parseDateOnly(todayIso)
  const dayMs = 24 * 60 * 60 * 1000
  const diffDays = Math.round((due.getTime() - today.getTime()) / dayMs)

  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Tomorrow'
  if (diffDays === -1) return 'Yesterday'
  return due.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function isOverdue(dueDate: string, todayIso: string): boolean {
  return parseDateOnly(dueDate).getTime() < parseDateOnly(todayIso).getTime()
}

/** 'Friday, 18 December' for the greeting line. */
export function formatFullDate(iso: string): string {
  return parseDateOnly(iso).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}

export const STATUS_LABELS: Record<string, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  done: 'Done',
}

export const SOUND_LABELS: Record<string, string> = {
  off: 'Off',
  rain: 'Rain',
  brown_noise: 'Brown noise',
  lofi: 'Lo-fi',
  waves: 'Waves',
  cafe: 'Café',
}

export const DISTRACTION_LABELS: Record<string, string> = {
  nothing: 'Nothing',
  phone: 'Phone',
  people: 'People',
  noise: 'Noise',
  tiredness: 'Tiredness',
}
