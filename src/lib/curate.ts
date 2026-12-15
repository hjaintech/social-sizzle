import type { AsideReason, Curation, LookGroup, Photo } from '../types'
import { hamming } from './analyze'

/** Two shots this close in hash are the same scene if also taken close in time. */
const NEAR_BITS = 10
const NEAR_MS = 10 * 60 * 1000
/** This close and they are the same picture whenever they were taken. */
const SAME_BITS = 4

export function targetCount(total: number): number {
  return Math.max(6, Math.min(12, Math.round(total * 0.4)))
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]
}

/**
 * Picks the best shots from a dump:
 * 1. groups lookalikes and keeps the best of each group,
 * 2. sets aside blurry and very dark shots,
 * 3. if still over the target, keeps the best shot from each stretch of time
 *    so the whole moment stays covered.
 * Nothing is deleted: every photo is either kept or set aside with a reason.
 */
export function curate(photos: Photo[]): Curation {
  const byTime = [...photos].sort((a, b) => a.takenAt - b.takenAt)
  const n = byTime.length

  // quality score, relative to this set
  const sharpRef = percentile(byTime.map((p) => p.f.sharpness), 0.9) || 1
  const score: Record<string, number> = {}
  for (const p of byTime) {
    const sharp = Math.min(1, p.f.sharpness / sharpRef)
    const exposure = 1 - Math.min(1, Math.abs(p.f.brightness - 0.5) * 2)
    score[p.id] = 0.6 * sharp + 0.25 * p.f.colorfulness + 0.15 * exposure
  }

  // union-find over lookalike pairs
  const parent = byTime.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const bits = hamming(byTime[i].f.hash, byTime[j].f.hash)
      const closeInTime = byTime[j].takenAt - byTime[i].takenAt <= NEAR_MS
      if (bits <= SAME_BITS || (bits <= NEAR_BITS && closeInTime)) parent[find(j)] = find(i)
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
    const ranked = [...group].sort((a, b) => score[b.id] - score[a.id])
    if (ranked.length > 1) {
      groups.push({ id: 'g' + groups.length, ids: ranked.map((p) => p.id), keepId: ranked[0].id })
      for (const p of ranked.slice(1)) aside[p.id] = 'lookalike'
    }
    candidates.push(ranked[0])
  }

  // blurry or dark, judged against the rest of the set
  const sharpMedian = percentile(candidates.map((p) => p.f.sharpness), 0.5)
  const flagged = new Map<string, AsideReason>()
  for (const p of candidates) {
    if (p.f.brightness < 0.1) flagged.set(p.id, 'dark')
    else if (sharpMedian > 0 && p.f.sharpness < sharpMedian * 0.18) flagged.set(p.id, 'blurry')
  }
  // never flag the whole set away
  if (flagged.size < candidates.length) {
    for (const [id, reason] of flagged) aside[id] = reason
    candidates = candidates.filter((p) => !flagged.has(p.id))
  }

  // still too many: best shot from each stretch of the timeline
  candidates.sort((a, b) => a.takenAt - b.takenAt)
  const target = targetCount(n)
  const beatenBy: Record<string, string> = {}
  if (candidates.length > target) {
    const keep = new Set<string>()
    for (let b = 0; b < target; b++) {
      const from = Math.floor((b * candidates.length) / target)
      const to = Math.floor(((b + 1) * candidates.length) / target)
      const stretch = candidates.slice(from, to).sort((x, y) => score[y.id] - score[x.id])
      const best = stretch[0]
      if (!best) continue
      keep.add(best.id)
      for (const p of stretch.slice(1)) {
        aside[p.id] = 'trimmed'
        beatenBy[p.id] = best.id
      }
    }
    candidates = candidates.filter((p) => keep.has(p.id))
  }

  return { keptIds: candidates.map((p) => p.id), aside, beatenBy, target, groups, score }
}

/** Keep a different take from a lookalike group. */
export function swapKeep(c: Curation, photos: Photo[], groupId: string, photoId: string): Curation {
  const group = c.groups.find((g) => g.id === groupId)
  if (!group || group.keepId === photoId || !group.ids.includes(photoId)) return c
  const aside = { ...c.aside }
  const wasKept = c.keptIds.includes(group.keepId)
  aside[group.keepId] = 'lookalike'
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

export function asideCounts(c: Curation): { lookalike: number; soft: number; trimmed: number; dropped: number } {
  const values = Object.values(c.aside)
  return {
    lookalike: values.filter((r) => r === 'lookalike').length,
    soft: values.filter((r) => r === 'blurry' || r === 'dark').length,
    trimmed: values.filter((r) => r === 'trimmed').length,
    dropped: values.filter((r) => r === 'dropped').length,
  }
}

/** What the kept photo has over the one set aside, in plain words. */
function edgeOver(kept: Photo, other: Photo): string | null {
  const exposure = (p: Photo) => 1 - Math.min(1, Math.abs(p.f.brightness - 0.5) * 2)
  const sharpGain = other.f.sharpness > 0 ? kept.f.sharpness / other.f.sharpness - 1 : 1
  const lightGain = exposure(kept) - exposure(other)
  const colorGain = kept.f.colorfulness - other.f.colorfulness
  const edges: [string, number][] = [
    ['sharper', sharpGain >= 0.15 ? sharpGain : 0],
    ['better lit', lightGain >= 0.08 ? lightGain * 2 : 0],
    ['more colorful', colorGain >= 0.05 ? colorGain * 2 : 0],
  ]
  const [word, gain] = edges.sort((a, b) => b[1] - a[1])[0]
  return gain > 0 ? word : null
}

function apart(a: Photo, b: Photo): string | null {
  if (!a.hasCaptureTime || !b.hasCaptureTime) return null
  const min = Math.round(Math.abs(a.takenAt - b.takenAt) / 60000)
  if (min < 1) return 'under a minute apart'
  if (min < 60) return `${min} min apart`
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${h} hr${m ? ` ${m} min` : ''} apart`
}

/**
 * Why one photo is set aside, and which kept photo it lost to, if any.
 * Built only from the photos' own pixels and capture times.
 */
export function asideNote(c: Curation, photos: Photo[], photoId: string): { why: string; keptId?: string } {
  const byId = new Map(photos.map((p) => [p.id, p]))
  const photo = byId.get(photoId)
  const reason = c.aside[photoId]
  if (!photo || !reason) return { why: '' }

  const keptPhoto = (id: string | undefined) => (id && c.keptIds.includes(id) ? byId.get(id) : undefined)
  const verdict = (kept: Photo) => {
    const edge = edgeOver(kept, photo)
    return edge ? `is ${edge}` : 'is only slightly better overall, so tap this one if you prefer it'
  }

  switch (reason) {
    case 'lookalike': {
      const kept = keptPhoto(c.groups.find((g) => g.ids.includes(photoId))?.keepId)
      if (!kept) return { why: 'Near copy of another shot that is also set aside.' }
      return { why: `Near copy of the kept shot shown here, which ${verdict(kept)}.`, keptId: kept.id }
    }
    case 'trimmed': {
      const kept = keptPhoto(c.beatenBy[photoId])
      const lead = `Cut to keep the set to ${c.target}.`
      if (!kept) return { why: lead }
      const when = apart(kept, photo)
      return { why: `${lead} The shot kept from the same stretch of time${when ? ` (${when})` : ''} ${verdict(kept)}.`, keptId: kept.id }
    }
    case 'blurry':
      return { why: 'Out of focus compared with the rest of the set.' }
    case 'dark':
      return { why: 'Too dark to read on a phone screen.' }
    case 'dropped':
      return { why: 'You took this one out.' }
  }
}
