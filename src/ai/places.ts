import type { Photo, Place } from '../types'
import { callAI } from './client'
import { b64 } from './captions'

/**
 * Names places from where the photos were taken and what they show, so a stop
 * reads "Pangong Lake" or "Fort Kochi" rather than the nearest town, and a set
 * with no GPS can still be named from a monument or a well-known view. Runs
 * when AI is on for this app (server/ai/places.ts holds the prompt). Sends per
 * stop its point, the town the offline list found and up to three small
 * previews, scenery before people. This is the one AI call that sends a
 * location (Harshit's call, 2026-12-15). The offline names stay the fallback:
 * a stop the AI leaves empty keeps its own name.
 */

const MAX_STOPS = 10
/** previews per stop: the ones most likely to show the place rather than the people */
const PER_STOP = 3
/** previews when no photo has a location and the AI goes by the pictures alone */
const NO_GPS = 6
const NAME_MAX = 40

const faces = (p: Photo) => p.f.eyes?.faces ?? 0
const alike = (a: Photo, b: Photo) => {
  if (!a.f.look || !b.f.look) return false
  let dot = 0
  for (let i = 0; i < a.f.look.length; i++) dot += a.f.look[i] * b.f.look[i]
  return dot >= 0.86
}

/**
 * The photos most likely to show where this was: no faces first (a monument,
 * a lake, a skyline, a sign), then the crispest, skipping near copies so each
 * preview shows something new. Portraits only fill in when there is nothing else.
 */
export function sceneryFirst(photos: Photo[], n: number): Photo[] {
  const ranked = [...photos].sort((a, b) => faces(a) - faces(b) || b.f.sharpness - a.f.sharpness)
  const out: Photo[] = []
  for (const p of ranked) {
    if (out.length >= n) break
    if (!out.some((q) => alike(p, q))) out.push(p)
  }
  for (const p of ranked) {
    if (out.length >= n) break
    if (!out.includes(p)) out.push(p)
  }
  return out
}

const clean = (s: unknown) => {
  const t = (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
  return t.length <= NAME_MAX && !/[\p{Extended_Pictographic}#{}]/u.test(t) ? t : ''
}

type Named = { name: string; area: string; country: string }
type Reply = { stops?: Array<{ name?: unknown; area?: unknown; country?: unknown }>; refused?: boolean }

async function ask(stops: Array<{ lat?: number; lon?: number; town: string; images: string[] }>, signal?: AbortSignal): Promise<Named[]> {
  const out = await callAI<Reply>('places', { stops }, signal)
  if (out.refused) throw new Error('The AI declined to name these places.')
  return stops.map((_, i) => {
    const s = out.stops?.[i]
    return { name: clean(s?.name), area: clean(s?.area), country: clean(s?.country) }
  })
}

/**
 * Names each stop from its GPS point and what its photos show. Without any
 * GPS, names the set from the pictures alone (a monument or a well-known
 * view), as one place over all the photos; nothing recognisable gives none.
 */
export async function namePlacesWithAI(places: Place[], kept: Photo[], byId: Map<string, Photo>, signal?: AbortSignal): Promise<Place[]> {
  const asked = places.filter((p) => p.geo).slice(0, MAX_STOPS)
  if (!asked.length) {
    const stills = kept.filter((p) => !p.clip)
    if (!stills.length) return places
    const [ai] = await ask([{ town: '', images: sceneryFirst(stills, NO_GPS).map(b64) }], signal)
    if (!ai.name) return places
    const sorted = [...kept].sort((a, b) => a.takenAt - b.takenAt)
    return [{ ...ai, photoIds: sorted.map((p) => p.id), start: sorted[0].takenAt, end: sorted[sorted.length - 1].takenAt }]
  }
  const answers = await ask(
    asked.map((p) => {
      const photos = p.photoIds.map((id) => byId.get(id)).filter((x): x is Photo => !!x && !x.clip)
      return { lat: p.geo!.lat, lon: p.geo!.lon, town: p.name, images: sceneryFirst(photos, PER_STOP).map(b64) }
    }),
    signal,
  )
  const named = new Map<Place, Named>(asked.map((p, i) => [p, answers[i]]))

  // the offline list's state and country win where it had them, so stops stay comparable
  const next: Place[] = []
  for (const p of places) {
    const ai = named.get(p)
    const q: Place = ai?.name ? { ...p, name: ai.name, area: p.area || ai.area, country: p.country || ai.country } : { ...p, photoIds: [...p.photoIds] }
    const prev = next[next.length - 1]
    // neighbouring stops the AI calls the same are one place
    if (prev && q.name && prev.name === q.name) {
      prev.photoIds.push(...q.photoIds)
      prev.end = q.end
      continue
    }
    next.push({ ...q, photoIds: [...q.photoIds] })
  }
  return next
}

/** Whether any stop's name changed. */
export const renamed = (a: Place[], b: Place[]) => a.length !== b.length || a.some((p, i) => p.name !== b[i].name)
