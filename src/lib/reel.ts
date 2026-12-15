import type { Chapter, Photo } from '../types'
import { LAST_SHOT_MS, SHOT_MS } from './story'
import { frame, type Framing } from './frame'

/**
 * A reel shot is one photo, or two wide photos stacked in a split frame.
 *
 * A landscape photo in a 9:16 frame either loses most of itself to the crop or
 * sits small on a blurred fill. Two of them stacked each get a 9:8 half, close
 * to their own shape, so both fill the screen. Portraits never pair: side by
 * side, each half would be a thin 9:32 strip.
 */
export type Shot = string[]

/** Wider than this (width over height), a photo can share a split shot. */
const WIDE = 1.15

export const isWide = (p: Pick<Photo, 'width' | 'height'>) => p.width / p.height > WIDE

/** The key of a split shot, for the user's "show these one at a time". */
export const pairKey = (a: string, b: string) => `${a}+${b}`

/** Below this share of the subject kept in a half, the photo is better shown whole on its own. */
const HALF_KEPT = 0.85

/**
 * Whether two wide photos look better sharing a split shot than one at a time.
 * On its own, a wide photo in 9:16 sits small on a blurred fill. Paired, each
 * fills a 9:8 half, which only helps if the half keeps its subject and the two
 * sit well together (one very dark beside one very bright reads as a mistake).
 */
export function pairsWell(a: Photo, b: Photo): boolean {
  if (!isWide(a) || !isWide(b)) return false
  if (Math.abs(a.f.brightness - b.f.brightness) > 0.3) return false
  return [a, b].every((p) => frame(p, HALF_ASPECT).kept >= HALF_KEPT)
}

/**
 * Cuts the chapters into shots. The app decides: two neighbouring photos in a
 * chapter share a shot when pairsWell says so, unless the user asked to see
 * that pair one at a time (`apart`). The opening shot (it carries the title)
 * and the closing shot always stand alone.
 */
export function reelShots(chapters: Chapter[], byId: Map<string, Photo>, apart: string[] = []): Shot[] {
  const all = chapters.flatMap((c) => c.photoIds)
  const first = all[0]
  const last = all[all.length - 1]
  const no = new Set(apart)
  const shots: Shot[] = []
  for (const c of chapters) {
    let i = 0
    while (i < c.photoIds.length) {
      const a = c.photoIds[i]
      const b = c.photoIds[i + 1]
      const pa = byId.get(a)
      const pb = b ? byId.get(b) : undefined
      // a clip always has the frame to itself
      if (pa && pb && !pa.clip && !pb.clip && a !== first && b !== last && !no.has(pairKey(a, b)) && pairsWell(pa, pb)) {
        shots.push([a, b])
        i += 2
      } else {
        shots.push([a])
        i += 1
      }
    }
  }
  return shots
}

/** A split shot holds half again as long, so both photos can be seen. Still on the beat. */
export const PAIR_MS = SHOT_MS * 1.5

export interface Timeline {
  starts: number[]
  lengths: number[]
  total: number
}

/**
 * When each shot starts and how long it holds. A clip holds for its own
 * stretch, which is chosen on the same 500 ms beat. Pass `byId` so clips are seen.
 */
export function timeline(shots: Shot[], byId?: Map<string, Photo>): Timeline {
  const starts: number[] = []
  const lengths: number[] = []
  let t = 0
  shots.forEach((s, i) => {
    const clip = s.length === 1 ? byId?.get(s[0])?.clip : undefined
    const own = clip ? Math.max(1000, Math.round((clip.length * 1000) / 500) * 500) : s.length > 1 ? PAIR_MS : SHOT_MS
    const len = i === shots.length - 1 ? Math.max(LAST_SHOT_MS, own) : own
    starts.push(t)
    lengths.push(len)
    t += len
  })
  return { starts, lengths, total: t }
}

/** Width over height of each half of a split shot in a 9:16 frame, with the gap between them. */
export const HALF_ASPECT = 9 / 8

/** How each photo of a shot is framed: the full 9:16 frame, or its half of a split. */
export function shotFramings(shot: Shot, byId: Map<string, Photo>): Framing[] {
  return shot.map((id) => frame(byId.get(id)!, shot.length > 1 ? HALF_ASPECT : 9 / 16, { allowFit: true }))
}
