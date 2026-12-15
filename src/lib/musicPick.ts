import type { Kind, Moment, Photo } from '../types'
import { LIBRARY, type Mood } from './library'
import { TRACKS, type MusicChoice, type TrackId } from './music'

/** One option in the music list. */
export interface MusicOption {
  choice: MusicChoice
  name: string
  /** how it feels, in a few words */
  line: string
  /** true when the post must carry a credit line */
  credit: boolean
}

interface Candidate extends MusicOption {
  kinds: Kind[]
  moods: Mood[]
  energy: number
  group: string
}

/** The four tracks composed in the app, described the same way as the library. */
const COMPOSED: Record<TrackId, { kinds: Kind[]; moods: Mood[]; energy: number }> = {
  sunny: { kinds: ['trip', 'everyday'], moods: ['bright', 'playful'], energy: 0.6 },
  mellow: { kinds: ['meal', 'everyday'], moods: ['chill', 'warm'], energy: 0.35 },
  drive: { kinds: ['party', 'event'], moods: ['night', 'groovy'], energy: 0.8 },
  glow: { kinds: ['everyday'], moods: ['dreamy', 'chill'], energy: 0.15 },
}

const MOOD_WORDS: Record<Mood, string> = {
  bright: 'Bright',
  warm: 'Warm',
  chill: 'Laid-back',
  playful: 'Playful',
  groovy: 'Groovy',
  night: 'After dark',
  dreamy: 'Dreamy',
  epic: 'Big and sweeping',
  india: 'Indian sounds',
}

const pace = (e: number) => (e < 0.3 ? 'calm' : e < 0.65 ? 'easy pace' : 'lively')

function candidates(): Candidate[] {
  const own: Candidate[] = TRACKS.map((t) => ({
    choice: { kind: 'track', id: t.id },
    name: t.name,
    line: t.line,
    credit: false,
    group: 'composed',
    ...COMPOSED[t.id],
  }))
  const lib: Candidate[] = LIBRARY.map((t) => ({
    choice: { kind: 'library', id: t.id },
    name: t.title,
    line: `${t.moods.map((m) => MOOD_WORDS[m]).join(', ')} · ${pace(t.energy)}`,
    credit: true,
    group: t.album,
    kinds: t.kinds,
    moods: t.moods,
    energy: t.energy,
  }))
  return [...lib, ...own]
}

/** How lively the music should be for each kind of set, 0 to 1. */
const TARGET: Record<Kind, number> = { party: 0.82, event: 0.68, trip: 0.58, everyday: 0.45, meal: 0.35 }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/**
 * The `count` tracks that best fit this set, best first. Only what the set
 * carries is used: its kind, where it was, and how the photos look (dark
 * photos lean to night moods, colourful ones to bright moods). Each album
 * appears at most twice, so the list has some range.
 */
export function rankMusic(moment: Moment, photos: Photo[], count = 10): MusicOption[] {
  const kind = moment.kind
  const light = mean(photos.map((p) => p.f.brightness))
  const colour = mean(photos.map((p) => p.f.colorfulness))
  const dark = photos.length > 0 && light < 0.36
  const vivid = colour > 0.45
  const inIndia = moment.places.some((p) => /india/i.test(p.country))
  let target = kind ? TARGET[kind] : 0.5
  if (dark) target += 0.08
  if (photos.length > 20) target += 0.05

  const scored = candidates().map((c) => {
    let s = 0
    if (kind && c.kinds.includes(kind)) s += 2
    s -= 2.5 * Math.abs(c.energy - target)
    if (dark && c.moods.includes('night')) s += 1
    if (dark && c.moods.includes('bright')) s -= 0.4
    if (!dark && c.moods.includes('night')) s -= 0.3
    if (vivid && (c.moods.includes('bright') || c.moods.includes('playful'))) s += 0.6
    if (!vivid && (c.moods.includes('chill') || c.moods.includes('dreamy'))) s += 0.3
    if (c.moods.includes('india')) s += inIndia ? 1.2 : -0.6
    // the composed tracks are a fallback, not the headline
    if (!c.credit) s -= 0.5
    return { c, s }
  })
  scored.sort((a, b) => b.s - a.s)
  const perGroup = new Map<string, number>()
  const out: MusicOption[] = []
  for (const { c } of scored) {
    const n = perGroup.get(c.group) ?? 0
    if (n >= 2) continue
    perGroup.set(c.group, n + 1)
    out.push({ choice: c.choice, name: c.name, line: c.line, credit: c.credit })
    if (out.length === count) break
  }
  return out
}
