import type { Chapter, Curation, Moment, Photo, Plan } from '../types'
import { dayCount, momentTitle } from './moment'
import { hamming } from './analyze'

const DAY = 24 * 60 * 60 * 1000

/** Clock time of a photo, e.g. "7:40 pm": a label the photos themselves carry. */
function clockOf(t: number): string {
  const d = new Date(t)
  const h = d.getHours()
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

function dayIndex(start: number, t: number): number {
  const a = new Date(start)
  const d0 = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()
  return Math.floor((t - d0) / DAY) + 1
}

/**
 * Turns kept photos into a story: the strongest shot opens, the runner-up
 * closes, and everything between runs in order, split by place when there are
 * several, by day when it spans days, else into three stretches of time.
 * Every format (reel, story, carousel, post) is cut from the same chapters.
 * Titles and stickers here only use what the photos carry (place, day, time);
 * with AI on, src/ai/chapters.ts renames them from what each photo shows.
 * A place goes on one sticker only, never on every frame.
 */
export function buildPlan(photos: Photo[], curation: Curation, moment: Moment): Plan {
  const byId = new Map(photos.map((p) => [p.id, p]))
  const kept = curation.keptIds.map((id) => byId.get(id)).filter((p): p is Photo => !!p)
  const ranked = [...kept].sort((a, b) => curation.score[b.id] - curation.score[a.id])
  const hook = ranked[0]
  const closer = kept.length >= 5 ? ranked[1] : undefined
  const middle = kept.filter((p) => p !== hook && p !== closer)

  const chapters: Chapter[] = []
  const push = (title: string, tag: string, list: Photo[], role?: Chapter['role']) => {
    if (list.length) chapters.push({ id: 'c' + chapters.length, title, tag, photoIds: list.map((p) => p.id), ...(role ? { role } : {}) })
  }
  const title = momentTitle(moment)
  if (hook) push('Best shot', '', [hook], 'open')

  const named = moment.places.filter((p) => p.name)
  const multiDay = dayCount(moment) > 1
  if (named.length >= 2) {
    // photos without a location ride along with the place before them
    const placeOf = new Map<string, number>()
    moment.places.forEach((pl, i) => pl.photoIds.forEach((id) => placeOf.set(id, i)))
    let current = 0
    let run: Photo[] = []
    let runPlace = -1
    const flush = () => {
      if (!run.length) return
      const pl = moment.places[runPlace]
      const d0 = dayIndex(moment.start, run[0].takenAt)
      const d1 = dayIndex(moment.start, run[run.length - 1].takenAt)
      const days = multiDay ? (d0 === d1 ? `Day ${d0}` : `Day ${d0}–${d1}`) + ' · ' : ''
      push(days + (pl?.name || 'On the way'), pl?.name || 'On the way', run)
      run = []
    }
    for (const p of middle) {
      current = placeOf.get(p.id) ?? current
      if (current !== runPlace) {
        flush()
        runPlace = current
      }
      run.push(p)
    }
    flush()
  } else if (multiDay) {
    const days = new Map<number, Photo[]>()
    for (const p of middle) {
      const d = dayIndex(moment.start, p.takenAt)
      days.set(d, [...(days.get(d) ?? []), p])
    }
    for (const [d, list] of days) push(`Day ${d}`, named[0]?.name ?? '', list)
  } else {
    const parts = Math.min(3, middle.length)
    for (let i = 0; i < parts; i++) {
      const slice = middle.slice(Math.floor((i * middle.length) / parts), Math.floor(((i + 1) * middle.length) / parts))
      push(clockOf(slice[0].takenAt), named[0]?.name ?? '', slice)
    }
  }
  if (closer) push('Runner-up', '', [closer], 'close')
  // a sticker says something new or nothing: the title frame already names the place
  const seen = new Set([title])
  for (const c of chapters) {
    if (seen.has(c.tag)) c.tag = ''
    else seen.add(c.tag)
  }

  const frames = framesOf(chapters, curation.score)

  // carousel collage: cover, then the strongest few of each chapter, in order.
  // Photos come before clips there (a clip's still is a video frame), and a
  // clip's still that repeats a photo already in is left out.
  const isClip = (id: string) => !!byId.get(id)?.clip
  const stillFirst = (a: string, b: string) => Number(isClip(a)) - Number(isClip(b)) || curation.score[b] - curation.score[a]
  const slides: string[] = []
  const room = 13
  const perChapter = Math.max(1, Math.floor((room - (closer ? 2 : 1)) / Math.max(1, chapters.length - (closer ? 2 : 1))))
  for (const c of chapters) {
    const pool = c.photoIds.filter((id) => !isClip(id) || !c.photoIds.some((o) => !isClip(o) && hamming(byId.get(o)!.f.hash, byId.get(id)!.f.hash) <= 10))
    const top = new Set([...(pool.length ? pool : c.photoIds)].sort(stillFirst).slice(0, c.role ? 1 : perChapter))
    for (const id of c.photoIds) if (top.has(id) && slides.length < room) slides.push(id)
  }

  return {
    chapters,
    shots: chapters.flatMap((c) => c.photoIds),
    frames,
    slides,
    // a post is one still: photos first, a clip's frame only when there are too few
    heroes: [...ranked.filter((p) => !p.clip), ...ranked.filter((p) => p.clip)].slice(0, 4).map((p) => p.id),
    title,
  }
}

/** The photo that stands for a chapter on its story frame: its strongest. */
export function framePhotoOf(c: Chapter, score: Record<string, number>): string {
  return [...c.photoIds].sort((a, b) => score[b] - score[a])[0]
}

/** One story frame per chapter: its strongest photo, with the chapter's tag as the sticker. */
export function framesOf(chapters: Chapter[], score: Record<string, number>): Plan['frames'] {
  return chapters.slice(0, 8).map((c, i) => ({
    photoId: framePhotoOf(c, score),
    sticker: c.tag,
    label: `${i + 1} · ${c.title}`,
  }))
}

/** Reel timing: a steady beat, with a longer hold on the last shot. */
export const SHOT_MS = 2000
export const LAST_SHOT_MS = 3000
export function reelMs(shots: number): number {
  return shots ? (shots - 1) * SHOT_MS + LAST_SHOT_MS : 0
}
export function clock(ms: number): string {
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
