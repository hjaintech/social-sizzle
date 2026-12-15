import type { AsideReason, Curation, LookGroup, Photo } from '../types'
import { hamming } from './analyze'
import { likeness } from './similar'

/** Shots taken this close together are the same moment if they also look alike. */
const NEAR_MS = 15 * 60 * 1000
/**
 * Model likeness: retakes of one plate or one view score about 0.7 to 0.8,
 * different scenes from the same outing stay near 0.5 or below.
 */
const NEAR_LOOK = 0.62
const SAME_LOOK = 0.86
/** Pixel-hash fallback when the model could not run. */
const NEAR_BITS = 10
const SAME_BITS = 4

function alike(a: Photo, b: Photo): boolean {
  const closeInTime = Math.abs(b.takenAt - a.takenAt) <= NEAR_MS
  if (a.f.look && b.f.look) {
    const l = likeness(a.f.look, b.f.look)
    return l >= SAME_LOOK || (l >= NEAR_LOOK && closeInTime)
  }
  const bits = hamming(a.f.hash, b.f.hash)
  return bits <= SAME_BITS || (bits <= NEAR_BITS && closeInTime)
}

/** Someone in the shot has their eyes shut. */
const blinked = (p: Photo) => (p.f.eyes?.closed ?? 0) > 0
/** Everyone who matters in the shot has their eyes shut. */
const allBlinked = (p: Photo) => !!p.f.eyes && p.f.eyes.faces > 0 && p.f.eyes.closed === p.f.eyes.faces

/** Why a lookalike that is not the kept take is set aside. */
const lookalikeReason = (p: Photo): AsideReason => (blinked(p) ? 'eyes' : 'lookalike')

function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]
}

/**
 * Picks the best shots from a dump:
 * 1. groups lookalikes and keeps the best of each group, preferring a take
 *    where nobody's eyes are shut,
 * 2. sets aside blurry and very dark shots, and shots where everyone blinked.
 * There is no cap on the count: every other photo is kept.
 * Nothing is deleted: every photo is either kept or set aside with a reason.
 */
export function curate(photos: Photo[]): Curation {
  const byTime = [...photos].sort((a, b) => a.takenAt - b.takenAt)
  const n = byTime.length

  // quality score, relative to this set; a video frame is softer than a
  // photo, so clips are judged against clips
  const sharpRef = new Map([false, true].map((clip) => [clip, percentile(byTime.filter((p) => !!p.clip === clip).map((p) => p.f.sharpness), 0.9) || 1]))
  const score: Record<string, number> = {}
  for (const p of byTime) {
    const sharp = Math.min(1, p.f.sharpness / sharpRef.get(!!p.clip)!)
    const exposure = 1 - Math.min(1, Math.abs(p.f.brightness - 0.5) * 2)
    score[p.id] = 0.6 * sharp + 0.25 * p.f.colorfulness + 0.15 * exposure
  }

  // union-find over lookalike pairs
  const parent = byTime.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      // a clip and a photo of the same scene both earn their place: one moves
      if (!byTime[i].clip !== !byTime[j].clip) continue
      if (alike(byTime[i], byTime[j])) parent[find(j)] = find(i)
    }
  }
  const members = new Map<number, Photo[]>()
  byTime.forEach((p, i) => {
    const root = find(i)
    members.set(root, [...(members.get(root) ?? []), p])
  })

  const aside: Record<string, AsideReason> = {}
  const groups: LookGroup[] = []
  let candidates: Photo[] = []
  for (const group of members.values()) {
    const ranked = [...group].sort((a, b) => Number(blinked(a)) - Number(blinked(b)) || score[b.id] - score[a.id])
    if (ranked.length > 1) {
      groups.push({ id: 'g' + groups.length, ids: ranked.map((p) => p.id), keepId: ranked[0].id })
      for (const p of ranked.slice(1)) aside[p.id] = lookalikeReason(p)
    }
    candidates.push(ranked[0])
  }

  // blurry, dark or everyone blinked, judged against the rest of the set
  const sharpMedian = new Map([false, true].map((clip) => [clip, percentile(candidates.filter((p) => !!p.clip === clip).map((p) => p.f.sharpness), 0.5)]))
  const clipCount = candidates.filter((p) => p.clip).length
  const flagged = new Map<string, AsideReason>()
  for (const p of candidates) {
    const median = sharpMedian.get(!!p.clip)!
    if (p.f.brightness < 0.1) flagged.set(p.id, 'dark')
    // with only a clip or two there is nothing fair to compare against
    else if (median > 0 && (!p.clip || clipCount >= 3) && p.f.sharpness < median * 0.18) flagged.set(p.id, 'blurry')
    // a clip runs a few seconds: one blink in its still does not sink it
    else if (!p.clip && allBlinked(p)) flagged.set(p.id, 'eyes')
  }
  // never flag the whole set away
  if (flagged.size < candidates.length) {
    for (const [id, reason] of flagged) aside[id] = reason
    candidates = candidates.filter((p) => !flagged.has(p.id))
  }

  candidates.sort((a, b) => a.takenAt - b.takenAt)
  return { keptIds: candidates.map((p) => p.id), aside, groups, score }
}

/** Keep a different take from a lookalike group. */
export function swapKeep(c: Curation, photos: Photo[], groupId: string, photoId: string): Curation {
  const group = c.groups.find((g) => g.id === groupId)
  if (!group || group.keepId === photoId || !group.ids.includes(photoId)) return c
  const aside = { ...c.aside }
  const wasKept = c.keptIds.includes(group.keepId)
  const old = photos.find((p) => p.id === group.keepId)
  aside[group.keepId] = old ? lookalikeReason(old) : 'lookalike'
  delete aside[photoId]
  const kept = wasKept ? c.keptIds.map((id) => (id === group.keepId ? photoId : id)) : [...c.keptIds, photoId]
  return {
    ...c,
    aside,
    keptIds: sortByTime(kept, photos),
    groups: c.groups.map((g) => (g.id === groupId ? { ...g, keepId: photoId } : g)),
  }
}

/** Move one photo between kept and set aside. */
export function togglePhoto(c: Curation, photos: Photo[], photoId: string): Curation {
  const aside = { ...c.aside }
  if (c.keptIds.includes(photoId)) {
    if (c.keptIds.length <= 1) return c
    aside[photoId] = 'dropped'
    return { ...c, aside, keptIds: c.keptIds.filter((id) => id !== photoId) }
  }
  delete aside[photoId]
  return { ...c, aside, keptIds: sortByTime([...c.keptIds, photoId], photos) }
}

function sortByTime(ids: string[], photos: Photo[]): string[] {
  const t = new Map(photos.map((p) => [p.id, p.takenAt]))
  return [...ids].sort((a, b) => (t.get(a) ?? 0) - (t.get(b) ?? 0))
}

export function asideCounts(c: Curation): { lookalike: number; soft: number; eyes: number; dropped: number } {
  const values = Object.values(c.aside)
  return {
    lookalike: values.filter((r) => r === 'lookalike').length,
    eyes: values.filter((r) => r === 'eyes').length,
    soft: values.filter((r) => r === 'blurry' || r === 'dark').length,
    dropped: values.filter((r) => r === 'dropped').length,
  }
}

/** For a photo set aside as a lookalike (or a lookalike with eyes shut): the similar photo that is kept, if any. */
export function similarKept(c: Curation, photoId: string): string | undefined {
  const reason = c.aside[photoId]
  if (reason !== 'lookalike' && reason !== 'eyes') return undefined
  const keepId = c.groups.find((g) => g.ids.includes(photoId))?.keepId
  return keepId && keepId !== photoId && c.keptIds.includes(keepId) ? keepId : undefined
}
