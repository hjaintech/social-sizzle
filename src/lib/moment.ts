import type { Kind, Moment, Photo } from '../types'
import { findPlaces } from './places'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export const KIND_LABEL: Record<Kind, string> = {
  trip: 'A trip',
  meal: 'A meal out',
  event: 'An event',
  party: 'A party',
  everyday: 'An everyday moment',
}
export const KINDS: Kind[] = ['trip', 'meal', 'event', 'party', 'everyday']

/** Calendar days touched, counting both ends: Fri night to Sun morning is 3. */
export function dayCount(m: Pick<Moment, 'start' | 'end'>): number {
  const a = new Date(m.start)
  const b = new Date(m.end)
  const d0 = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()
  const d1 = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()
  return Math.round((d1 - d0) / DAY) + 1
}

/** Reads what it can from the kept photos. Everything here stays editable. */
export function detectMoment(kept: Photo[]): Moment {
  const sorted = [...kept].sort((a, b) => a.takenAt - b.takenAt)
  const start = sorted[0]?.takenAt ?? Date.now()
  const end = sorted[sorted.length - 1]?.takenAt ?? start
  const places = findPlaces(sorted)
  const kind = guessKind(sorted, places.filter((p) => p.name).length)
  return { kind, name: '', places, located: sorted.filter((p) => p.geo).length, start, end, who: '', highlight: '', voice: 'short' }
}

/**
 * A first guess at the kind from the clock and the map alone. It is only a
 * starting point: the details screen shows it as a guess and it can be changed
 * in one tap. A trip is a safe call (several places or several days); the rest
 * lean on when the photos were taken.
 */
export function guessKind(sorted: Photo[], namedPlaces: number): Kind {
  const start = sorted[0]?.takenAt ?? 0
  const end = sorted[sorted.length - 1]?.takenAt ?? start
  const hours = (end - start) / HOUR
  if (namedPlaces >= 2 || hours >= 36) return 'trip'
  const h = new Date(start).getHours() + new Date(start).getMinutes() / 60
  const mealtime = (h >= 7 && h < 10.5) || (h >= 11.5 && h < 15) || (h >= 18 && h < 22.5)
  if (hours <= 3.5 && mealtime && sorted.length >= 3) return 'meal'
  const endH = new Date(end).getHours()
  if ((h >= 20 || endH < 4) && hours >= 1.5) return 'party'
  if (hours >= 1) return 'event'
  return 'everyday'
}

export function placeNames(m: Moment): string[] {
  const out: string[] = []
  for (const p of m.places) if (p.name && out[out.length - 1] !== p.name) out.push(p.name)
  return out
}

/** The widest label every place shares: the city, else the state, else the country. */
export function areaName(m: Moment): string {
  const named = m.places.filter((p) => p.name)
  if (!named.length) return ''
  const same = (key: 'name' | 'area' | 'country') => named.every((p) => p[key] === named[0][key])
  if (same('name')) return named[0].name
  if (same('area')) return named[0].area
  if (same('country')) return named[0].country
  return named[0].name
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function whenText(m: Moment): string {
  const a = new Date(m.start)
  const b = new Date(m.end)
  if (dayCount(m) === 1) return `${WEEKDAYS[a.getDay()]} ${a.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return `${a.getDate()}–${b.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`
  }
  return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`
}

export function dayPart(time: number): string {
  const h = new Date(time).getHours()
  if (h < 11) return 'Breakfast'
  if (h < 16) return 'Lunch'
  if (h < 18) return 'Afternoon'
  if (h < 23) return 'Dinner'
  return 'Late night'
}

export function whenSub(m: Moment): string {
  const days = dayCount(m)
  if (days > 1) return `${days} days`
  const mins = Math.round((m.end - m.start) / 60000)
  const span = mins < 50 ? `about ${Math.max(5, Math.round(mins / 5) * 5)} minutes` : `about ${Math.max(1, Math.round(mins / 60))} hour${Math.round(mins / 60) > 1 ? 's' : ''}`
  return `${dayPart(m.start)}, ${span}`
}

export function whereText(m: Moment): { main: string; sub: string } {
  const names = placeNames(m)
  if (!names.length) return { main: '', sub: '' }
  const area = areaName(m)
  const country = m.places.find((p) => p.name)?.country ?? ''
  const main = area && area !== country && country ? `${area}, ${country}` : area || names[0]
  return { main, sub: names.length > 1 ? names.join(' → ') : 'One place, the whole time' }
}

/** The questions change with the kind; the fields they fill do not. */
export function questionsFor(m: Moment): { whoQ: string; who: string[]; highlightQ: string; highlights: string[] } {
  const names = placeNames(m)
  switch (m.kind) {
    case 'trip':
      return { whoQ: 'Who were you with?', who: ['Partner', 'Friends', 'Family', 'Solo'], highlightQ: 'Best moment?', highlights: names.length > 1 ? names.slice(0, 3) : ['The views', 'The food', 'The people'] }
    case 'meal':
      return { whoQ: 'Who was at the table?', who: ['Partner', 'Friends', 'Family', 'Team'], highlightQ: 'Best part?', highlights: ['The food', 'The room', 'The company'] }
    case 'event':
      return { whoQ: 'Who were you there with?', who: ['Team', 'Friends', 'Colleagues', 'Solo'], highlightQ: 'Best moment?', highlights: ['The demo', 'The people', 'The result'] }
    case 'party':
      return { whoQ: 'Whose party?', who: ['Friends', 'Family', 'Team', 'Mine'], highlightQ: 'Best moment?', highlights: ['The dancing', 'The toast', 'The people'] }
    default:
      return { whoQ: 'Who is this with?', who: ['Partner', 'Friends', 'Family', 'Solo'], highlightQ: 'Best part?', highlights: ['The light', 'The place', 'The people'] }
  }
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
export const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n)

/** Short title for covers and title frames. */
export function momentTitle(m: Moment): string {
  if (m.name.trim()) return m.name.trim()
  const area = areaName(m)
  const days = dayCount(m)
  if (m.kind === 'trip' && area) return days > 1 ? `${area} in ${days} days` : area
  if (area) return area
  return whenText(m)
}
