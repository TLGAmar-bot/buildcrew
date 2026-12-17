import { describe, expect, it } from 'vitest'
import { addDays, format, subDays } from 'date-fns'
import {
  cn,
  dueToneClass,
  firstName,
  firstNamePossessive,
  formatDayAndTime,
  formatDayLabel,
  formatLongDate,
  formatShortDate,
  getDueInfo,
  initials,
  pluralize,
} from './utils'

const iso = (date: Date) => format(date, 'yyyy-MM-dd')

describe('string helpers', () => {
  it('builds initials from the first two words', () => {
    expect(initials('Maya Chen')).toBe('MC')
    expect(initials('  jordan   lee  ')).toBe('JL')
    expect(initials('priya')).toBe('P')
    expect(initials('Ana Maria de la Cruz')).toBe('AM')
    expect(initials('')).toBe('?')
    expect(initials(null)).toBe('?')
    expect(initials('   ')).toBe('?')
  })

  it('extracts the first name', () => {
    expect(firstName('Maya Chen')).toBe('Maya')
    expect(firstName('  Jordan   Lee ')).toBe('Jordan')
    expect(firstName(null)).toBe('there')
    expect(firstName(undefined)).toBe('there')
  })

  it('formats possessives', () => {
    expect(firstNamePossessive('Maya Chen')).toBe("Maya's")
    expect(firstNamePossessive('James')).toBe("James'")
    expect(firstNamePossessive(null)).toBe("there's")
  })

  it('pluralizes counts', () => {
    expect(pluralize(1, 'task')).toBe('1 task')
    expect(pluralize(0, 'task')).toBe('0 tasks')
    expect(pluralize(3, 'project')).toBe('3 projects')
    expect(pluralize(2, 'person', 'people')).toBe('2 people')
    expect(pluralize(1, 'person', 'people')).toBe('1 person')
  })
})

describe('date helpers', () => {
  it('formats calendar dates', () => {
    const date = new Date(2026, 11, 16, 10, 30)
    expect(formatLongDate(date)).toBe('Wednesday, December 16')
    expect(formatLongDate(iso(date))).toBe('Wednesday, December 16')
    expect(formatShortDate('2026-12-16T08:00:00.000Z')).toMatch(/Dec 1[56]/)
    expect(formatShortDate(null)).toBe('')
  })

  it('labels days relative to today', () => {
    const today = new Date()
    const noon = (d: Date) => {
      const copy = new Date(d)
      copy.setHours(12, 0, 0, 0)
      return copy.toISOString()
    }
    expect(formatDayLabel(noon(today))).toBe('Today')
    expect(formatDayLabel(noon(subDays(today, 1)))).toBe('Yesterday')
    expect(formatDayLabel(noon(addDays(today, 1)))).toBe('Tomorrow')
    expect(formatDayLabel(noon(addDays(today, 5)))).toBe(format(addDays(today, 5), 'EEEE, MMM d'))
  })

  it('formats day and time for chat timestamps', () => {
    const today = new Date()
    expect(formatDayAndTime(today.toISOString())).toMatch(/^Today at \d{1,2}:\d{2} (AM|PM)$/)
    expect(formatDayAndTime(subDays(today, 1).toISOString())).toMatch(/^Yesterday at /)
    expect(formatDayAndTime(subDays(today, 4).toISOString())).toMatch(/^[A-Z][a-z]{2} \d{1,2} · /)
  })
})

describe('due date status', () => {
  const today = new Date()

  it('returns null for missing or invalid dates', () => {
    expect(getDueInfo(null)).toBeNull()
    expect(getDueInfo(undefined)).toBeNull()
    expect(getDueInfo('')).toBeNull()
  })

  it('reports overdue tasks by number of days', () => {
    expect(getDueInfo(iso(subDays(today, 1)))).toEqual({ label: '1 day overdue', tone: 'overdue' })
    expect(getDueInfo(iso(subDays(today, 4)))).toEqual({ label: '4 days overdue', tone: 'overdue' })
  })

  it('reports today, tomorrow and the three-day soon window', () => {
    expect(getDueInfo(iso(today))).toEqual({ label: 'Due today', tone: 'today' })
    expect(getDueInfo(iso(addDays(today, 1)))).toEqual({ label: 'Due tomorrow', tone: 'soon' })
    expect(getDueInfo(iso(addDays(today, 2)))).toEqual({ label: 'Due in 2 days', tone: 'soon' })
    expect(getDueInfo(iso(addDays(today, 3)))).toEqual({ label: 'Due in 3 days', tone: 'soon' })
  })

  it('shows a short date beyond the soon window', () => {
    const later = addDays(today, 6)
    expect(getDueInfo(iso(later))).toEqual({ label: `Due ${format(later, 'MMM d')}`, tone: 'normal' })
  })

  it('maps tones to text colors', () => {
    expect(dueToneClass('overdue')).toBe('text-rose-600')
    expect(dueToneClass('today')).toBe('text-orange-600')
    expect(dueToneClass('soon')).toBe('text-amber-700')
    expect(dueToneClass('normal')).toBe('text-stone-500')
  })
})

describe('cn', () => {
  it('merges conditional classes and resolves Tailwind conflicts', () => {
    expect(cn('px-2 py-1', false && 'hidden', 'px-4')).toBe('py-1 px-4')
    expect(cn('text-sm', undefined, null, 'font-bold')).toBe('text-sm font-bold')
  })
})
