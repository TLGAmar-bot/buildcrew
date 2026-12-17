import { clsx, type ClassValue } from 'clsx'
import {
  differenceInCalendarDays,
  format,
  formatDistanceToNowStrict,
  isToday,
  isTomorrow,
  isYesterday,
  parseISO,
} from 'date-fns'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const PROJECT_COLORS = [
  '#4F3FF0',
  '#0E8F84',
  '#E0652B',
  '#D6427A',
  '#2F7DD1',
  '#7A55D9',
  '#5B8C2A',
  '#C28A16',
]

export const AVATAR_COLORS = [
  '#4F3FF0',
  '#0E8F84',
  '#E0652B',
  '#D6427A',
  '#2F7DD1',
  '#7A55D9',
  '#5B8C2A',
  '#C28A16',
]

export function initials(name: string | null | undefined) {
  if (!name) return '?'
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
  if (parts.length === 0) return '?'
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('')
}

export function firstName(name: string | null | undefined) {
  if (!name) return 'there'
  return name.trim().split(/\s+/)[0] ?? name
}

export function formatFullDate(date: Date | string, pattern = 'EEE, MMM d') {
  const value = typeof date === 'string' ? parseISO(date) : date
  return format(value, pattern)
}

export function formatLongDate(date: Date | string) {
  return formatFullDate(date, 'EEEE, MMMM d')
}

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return ''
  return format(parseISO(iso), 'MMM d, yyyy · h:mm a')
}

export function formatShortDate(iso: string | null | undefined) {
  if (!iso) return ''
  return format(parseISO(iso), 'MMM d')
}

export function relativeTime(iso: string | null | undefined) {
  if (!iso) return ''
  try {
    return formatDistanceToNowStrict(parseISO(iso), { addSuffix: true })
  } catch {
    return ''
  }
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'normal'

/**
 * Due dates are calendar dates (YYYY-MM-DD), so compare using local calendar days.
 */
export function getDueInfo(dueDate: string | null | undefined): { label: string; tone: DueTone } | null {
  if (!dueDate) return null
  const date = parseISO(dueDate)
  if (Number.isNaN(date.getTime())) return null
  const today = new Date()
  const diff = differenceInCalendarDays(date, today)
  if (diff < 0) {
    const days = Math.abs(diff)
    return { label: days === 1 ? '1 day overdue' : `${days} days overdue`, tone: 'overdue' }
  }
  if (isToday(date)) return { label: 'Due today', tone: 'today' }
  if (isTomorrow(date)) return { label: 'Due tomorrow', tone: 'soon' }
  if (diff <= 3) return { label: `Due in ${diff} days`, tone: 'soon' }
  return { label: `Due ${format(date, 'MMM d')}`, tone: 'normal' }
}

export function dueToneClass(tone: DueTone) {
  switch (tone) {
    case 'overdue':
      return 'text-rose-600'
    case 'today':
      return 'text-orange-600'
    case 'soon':
      return 'text-amber-700'
    default:
      return 'text-stone-500'
  }
}

export function formatDayLabel(iso: string) {
  const date = parseISO(iso)
  if (isToday(date)) return 'Today'
  if (isYesterday(date)) return 'Yesterday'
  if (isTomorrow(date)) return 'Tomorrow'
  return format(date, 'EEEE, MMM d')
}

export function formatTime(iso: string) {
  return format(parseISO(iso), 'h:mm a')
}

export function formatDayAndTime(iso: string) {
  const date = parseISO(iso)
  if (isToday(date)) return `Today at ${format(date, 'h:mm a')}`
  if (isYesterday(date)) return `Yesterday at ${format(date, 'h:mm a')}`
  return format(date, 'MMM d · h:mm a')
}

export function firstNamePossessive(name: string | null | undefined) {
  const first = firstName(name)
  return first.endsWith('s') ? `${first}'` : `${first}'s`
}

export function pluralize(count: number, singular: string, plural?: string) {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`
}

export function todayISO() {
  return format(new Date(), 'yyyy-MM-dd')
}

/** Prefix path with the app's deployed base URL (e.g. `/buildcrew/` on GitHub Pages). */
export function appUrl(path = '') {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '')
  const clean = path.replace(/^\/+/, '')
  return `${window.location.origin}${base}/${clean}`
}

export function inviteLink(token: string) {
  return appUrl(`join/${token}`)
}

export async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  document.body.removeChild(area)
}
