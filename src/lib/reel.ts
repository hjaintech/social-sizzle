import type { Chapter, Photo } from '../types'
import { LAST_SHOT_MS, SHOT_MS } from './story'
import { frame, type Framing } from './frame'
import { arrange } from './collage'

/**
 * A reel shot is one photo, or a collage of two to four photos sharing the
 * 9:16 frame.
 *
 * A landscape photo alone in a 9:16 frame either loses most of itself to the
 * crop or sits small on a blurred fill. Stacked with others, each gets a tile
 * close to its own shape and the screen is filled. The app decides which
 * photos share a frame; the user can only ask to see a collage one at a time.
 */
export type Shot = string[]

/** Wider than this (width over height), a photo is a landscape. */
const WIDE = 1.15

export const isWide = (p: Pick<Photo, 'width' | 'height'>) => p.width / p.height > WIDE

/** The key of a collage, for the user's "show these one at a time". */
export const groupKey = (ids: string[]) => ids.join('+')

/** Reel frame at export size, and the gap between collage tiles. */
const FRAME_W = 1080
const FRAME_H = 1920
const TILE_GAP = 12
const COLLAGE_MAX = 4
/** Below this share of its subject kept in a tile, a photo does not go in that collage. */
const TILE_KEPT = 0.75
/** A cut past this (about twice as wide or tall as the photo) means the photo sits small on a blurred fill. */
const MAX_CUT = Math.log(2.1)
/** Every shot costs this much: the reel should stack photos, not file them one by one. */
const SHOT_COST = 0.6
/** A photo alone on a blurred fill wastes most of the screen. */
const FIT_COST = 2
/** A collage across two chapters mixes places or times. */
const CROSS_COST = 0.5

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** One photo of a shot: where it sits (fractions of the frame) and how it is cropped. */
export interface ShotTile {
  id: string
  rect: Rect
  framing: Framing
}

const layouts = new Map<string, { rects: Rect[]; score: number }>()

function collageOf(photos: Photo[]) {
  const key = photos.map((p) => `${p.id}:${p.width}x${p.height}`).join('|')
  let got = layouts.get(key)
  if (!got) {
    got = arrange(
      photos.map((p) => p.width / p.height),
      FRAME_W,
      FRAME_H,
      { margin: 0, gap: TILE_GAP, rowMax: 2, minSide: 220, columns: true },
    )
    if (layouts.size > 500) layouts.clear()
    layouts.set(key, got)
  }
  return got
}

/** How costly a shot of these photos is; Infinity when they should not share a frame. */
function shotCost(photos: Photo[], chapterOf: Map<string, number>): number {
  if (photos.length === 1) {
    const cut = Math.abs(Math.log(photos[0].width / photos[0].height / (9 / 16)))
    return SHOT_COST + (cut > MAX_CUT ? FIT_COST : cut)
  }
  const { rects, score } = collageOf(photos)
  if (score >= 10) return Infinity
  if (photos.some((p, i) => frame(p, rects[i].w / rects[i].h).kept < TILE_KEPT)) return Infinity
  const light = photos.map((p) => p.f.brightness)
  // one very dark beside one very bright reads as a mistake, but less than a photo sitting small
  const clash = Math.max(0, Math.max(...light) - Math.min(...light) - 0.25) * 4
  const chapters = new Set(photos.map((p) => chapterOf.get(p.id)))
  return SHOT_COST + score * photos.length + clash + CROSS_COST * (chapters.size - 1)
}

/**
 * Cuts the chapters into shots. The app decides: photos next to each other
 * in the story share a collage when that fills the frame better than showing
 * them one by one, unless the user asked to see that collage one at a time
 * (`apart`). The opening shot (it carries the title), the closing shot and
 * video clips always have the frame to themselves.
 */
export function reelShots(chapters: Chapter[], byId: Map<string, Photo>, apart: string[] = []): Shot[] {
  const all = chapters.flatMap((c) => c.photoIds).filter((id) => byId.has(id))
  const chapterOf = new Map<string, number>()
  chapters.forEach((c, i) => c.photoIds.forEach((id) => chapterOf.set(id, i)))
  const solo = new Set(apart.flatMap((k) => k.split('+')))
  const n = all.length
  const alone = (i: number) => i === 0 || i === n - 1 || !!byId.get(all[i])!.clip || solo.has(all[i])
  // cheapest way to show photos [0, i), and where its last shot starts
  const best = new Array<number>(n + 1).fill(Infinity)
  const from = new Array<number>(n + 1).fill(0)
  best[0] = 0
  for (let i = 1; i <= n; i++) {
    for (let k = 1; k <= Math.min(COLLAGE_MAX, i); k++) {
      if (k > 1 && Array.from({ length: k }, (_, j) => i - k + j).some(alone)) break
      const cost = best[i - k] + shotCost(all.slice(i - k, i).map((id) => byId.get(id)!), chapterOf)
      if (cost < best[i]) {
        best[i] = cost
        from[i] = i - k
      }
    }
  }
  const shots: Shot[] = []
  for (let i = n; i > 0; i = from[i]) shots.unshift(all.slice(from[i], i))
  return shots
}

/** Where each photo of a shot sits and how it is cropped: the whole 9:16 frame, or its tile of a collage. */
export function shotLayout(shot: Shot, byId: Map<string, Photo>): ShotTile[] {
  const photos = shot.map((id) => byId.get(id)!)
  if (photos.length === 1) return [{ id: shot[0], rect: { x: 0, y: 0, w: 1, h: 1 }, framing: frame(photos[0], 9 / 16, { allowFit: true }) }]
  const { rects } = collageOf(photos)
  return rects.map((r, i) => ({
    id: shot[i],
    rect: { x: r.x / FRAME_W, y: r.y / FRAME_H, w: r.w / FRAME_W, h: r.h / FRAME_H },
    framing: frame(photos[i], r.w / r.h),
  }))
}

/** A collage holds longer, so every photo in it can be seen: 3, 3.5 or 4 s for 2, 3 or 4 photos. Still on the beat. */
export const collageMs = (photos: number) => (photos < 2 ? SHOT_MS : SHOT_MS + 500 * photos)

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
    const own = clip ? Math.max(1000, Math.round((clip.length * 1000) / 500) * 500) : collageMs(s.length)
    const len = i === shots.length - 1 ? Math.max(LAST_SHOT_MS, own) : own
    starts.push(t)
    lengths.push(len)
    t += len
  })
  return { starts, lengths, total: t }
}
