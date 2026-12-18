/** Browser notifications for "notify me when it ends". */

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported'
}

/** Ask once, when the user turns the toggle on. */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!notificationsSupported()) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  return (await Notification.requestPermission()) === 'granted'
}

export function notifySessionEnded(taskTitle: string | null, minutes: number | null): void {
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  const subject = taskTitle ? `"${taskTitle}"` : 'your focus session'
  const length = minutes ? `${minutes} min ` : ''
  new Notification('Focus session done', {
    body: `${length}on ${subject}. Take a break, then check in.`,
    tag: 'focuslens-session-end',
  })
}
