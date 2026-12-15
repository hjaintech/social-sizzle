import type { Moment, Voice } from '../types'
import { areaName, dayCount, dayPart, momentTitle, numberWord, placeNames, whenText } from './moment'

/**
 * Short captions are a casual one-liner, a mood rather than a recap of the
 * day. Harshit's call: never say who was there (no partner, friends, family),
 * so nothing in the caption points at a person. Each ends with an emoji or
 * two (Harshit asked for them; captions are the user's post, not app UI).
 * {place} lines are used only when the set has a place.
 */
const SHORT_LINES: Record<string, string[]> = {
  trip: ['{place}, you were worth it. ✈️🌄', 'Out of office, clearly. 🌴😎', 'Collecting views, not things. 📸✨', 'Would go back tomorrow. 🧳💛', 'Camera roll: full. Heart: also full. 📷❤️'],
  meal: ['Ate well. No notes. 🍽️😋', 'Good food, good mood. 🍜✨', '{place} fed me well. 🤤', 'Calories do not count today. 🍰', 'Worth every bite. 😋🔥'],
  event: ['Glad I showed up. 🙌', 'Worth leaving the house for. ✨', '{place}, good call. 👌', 'Came, saw, took too many photos. 📸😅'],
  party: ['Still recovering. 🥳😴', 'Ten out of ten, would do again. 🎉', 'Good night, no regrets. 🌙✨', 'Some nights just work. 🪩💃'],
  everyday: ['Just a good day. ☀️', 'Small things, good day. 🌿✨', 'Saving this one for later. 📌', 'Nothing special. Everything nice. 🙂'],
}

/** One casual line for the set, picked by its start time so it stays put. */
function shortLine(m: Moment, place: string): string {
  const pool = (SHORT_LINES[m.kind ?? 'everyday'] ?? SHORT_LINES.everyday).filter((l) => place || !l.includes('{place}'))
  return pool[Math.floor(m.start / 60000) % pool.length].replace('{place}', place)
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)

/**
 * Writes a caption from the moment's fields and nothing else: what it was,
 * where, when and the highlight the user picked; never who was there.
 * No detail is invented, so a field left empty simply drops its sentence.
 */
export function writeCaption(m: Moment, voice: Voice): string {
  const names = placeNames(m)
  const area = areaName(m)
  const days = dayCount(m)
  const hl = m.highlight.trim()
  const name = m.name.trim()
  const place = names[0] ?? ''
  const part = dayPart(m.start)

  if (m.kind === 'trip') {
    const daysText = days > 1 ? `${cap(numberWord(days))} days` : 'One day'
    if (voice === 'short') return shortLine(m, area || place)
    if (voice === 'guide') {
      const lines = [`${days} day${days > 1 ? 's' : ''} in ${area || name || 'one trip'}, in order:`]
      names.forEach((n, i) => lines.push(`${i + 1}. ${n}${hl && n === hl ? ', the highlight' : ''}`))
      lines.push('Save it for your own trip.')
      return lines.join('\n')
    }
    return [
      names.length > 1 ? `${daysText}, ${numberWord(names.length)} stops, one overfull camera roll.` : `${daysText} in ${area || 'one place'}.`,
      names.length > 1 && `${list(names)}.`,
      hl && `${hl} still wins.`,
    ]
      .filter(Boolean)
      .join(' ')
  }

  // meal, event, party, everyday, or not yet known: one place, one stretch of time
  const what = name || (m.kind === 'meal' ? part : m.kind === 'event' ? 'The event' : m.kind === 'party' ? 'The party' : part)
  // a place the user typed is usually a venue ("at"); one read from GPS is a city ("in")
  const typed = m.places.find((p) => p.name)?.area === ''
  const at = place ? ` ${typed ? 'at' : 'in'} ${place}` : ''
  if (voice === 'short') return shortLine(m, place)
  if (voice === 'guide') {
    return [
      `${cap(what)}, the short version:`,
      place && `Where: ${place}`,
      `When: ${whenText(m)}${days > 1 ? `, ${days} days` : `, ${part.toLowerCase()}`}`,
      hl && `Best part: ${hl.toLowerCase()}`,
      'Save it for later.',
    ]
      .filter(Boolean)
      .join('\n')
  }
  return [`${cap(what)}${at}${days > 1 ? `, ${numberWord(days)} days of it` : ''}.`, hl && `${hl} was the best part.`].filter(Boolean).join(' ')
}

const tag = (s: string) => '#' + s.toLowerCase().replace(/[^a-z0-9]+/g, '')

export function hashtags(m: Moment): string[] {
  const out = new Set<string>()
  const area = areaName(m)
  if (area) out.add(tag(area))
  for (const n of placeNames(m).slice(0, 3)) out.add(tag(n))
  if (m.name.trim()) out.add(tag(m.name))
  const kindTag = { trip: 'travel', meal: 'foodie', event: 'event', party: 'party', everyday: 'everyday' }[m.kind ?? 'everyday']
  out.add('#' + kindTag)
  return [...out].filter((t) => t.length > 1).slice(0, 5)
}

/** The facts a caption was built from, shown so the user can see nothing was made up. */
export function usedDetails(m: Moment): string[] {
  const a = new Date(m.start)
  return [momentTitle(m), whenText(m).replace(` ${a.getFullYear()}`, ''), m.highlight].filter((s) => s && s.trim())
}

/** Words on the story's title frame, since a story has no caption. Other frames carry their chapter's sticker. */
export function storyWords(m: Moment): { title: string } {
  return { title: momentTitle(m) }
}
