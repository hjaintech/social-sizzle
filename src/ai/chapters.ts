import type { Chapter, Moment, Photo } from '../types'
import { callAI } from './client'
import { b64, factsOf, finish, placeTokens } from './captions'
import type { Mood } from '../lib/library'
import type { Vibe } from '../lib/musicPick'

/**
 * Names each chapter from what its photos show, for the story frame labels and
 * stickers and the reel's chapter list. Runs when AI is on for this app
 * (server/ai/chapters.ts holds the prompt). Sends up to three small previews
 * per chapter, the frame's photo first; places go out as tokens only.
 * Chapters past the limit, or ones the AI gets wrong, keep their own names.
 * The same call reads the set's look and feel once, to pick its music.
 */

const MOODS: Mood[] = ['bright', 'warm', 'chill', 'playful', 'groovy', 'night', 'dreamy', 'epic', 'folk']

function vibeOf(raw: { indian?: unknown; moods?: unknown; energy?: unknown } | undefined): Vibe | null {
  if (!raw || typeof raw.indian !== 'boolean') return null
  const moods = Array.isArray(raw.moods) ? raw.moods.filter((m): m is Mood => MOODS.includes(m as Mood)).slice(0, 3) : []
  const energy = typeof raw.energy === 'number' && Number.isFinite(raw.energy) ? Math.max(0, Math.min(1, raw.energy)) : 0.5
  return { indian: raw.indian, moods, energy }
}

const MAX_CHAPTERS = 12
const TITLE_MAX = 28
const STICKER_MAX = 28

export async function nameChaptersWithAI(
  chapters: Chapter[],
  /** the photo on each chapter's story frame */
  framePhoto: (c: Chapter) => string,
  byId: Map<string, Photo>,
  m: Moment,
  signal?: AbortSignal,
): Promise<{ chapters: Chapter[]; vibe: Vibe | null }> {
  const asked = chapters.slice(0, MAX_CHAPTERS)
  const groups = asked.map((c) => {
    const first = framePhoto(c)
    const rest = c.photoIds.filter((id) => id !== first)
    // the frame's photo, then two more spread across the chapter
    const more = rest.length <= 2 ? rest : [rest[Math.floor(rest.length / 3)], rest[Math.floor((2 * rest.length) / 3)]]
    return [first, ...more].map((id) => byId.get(id)).filter((p): p is Photo => !!p)
  })
  const out = await callAI<{ chapters?: Array<{ title?: unknown; sticker?: unknown }>; music?: { indian?: unknown; moods?: unknown; energy?: unknown }; refused?: boolean }>(
    'chapters',
    { chapters: groups.map((g) => g.map(b64)), facts: factsOf(m) },
    signal,
  )
  if (out.refused) throw new Error('The AI declined to name these photos.')
  const { tokens } = placeTokens(m)
  const named = out.chapters ?? []
  const used = new Set<string>()
  const result = chapters.map((c, i) => {
    const n = i < asked.length ? named[i] : undefined
    const title = typeof n?.title === 'string' ? finish(n.title, tokens, TITLE_MAX, false).replace(/[.]+$/, '') : ''
    let sticker = typeof n?.sticker === 'string' ? finish(n.sticker, tokens, STICKER_MAX, false).replace(/[.]+$/, '') : ''
    if (used.has(sticker.toLowerCase())) sticker = ''
    if (sticker) used.add(sticker.toLowerCase())
    return title ? { ...c, title, tag: sticker } : c
  })
  return { chapters: result, vibe: vibeOf(out.music) }
}
