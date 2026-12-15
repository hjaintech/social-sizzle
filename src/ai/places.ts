import type { Photo, Place } from '../types'
import { callAI } from './client'
import { b64 } from './captions'

/**
 * Names each stop from its GPS point and what its photos show, so a stop reads
 * "Pangong Lake" or "Fort Kochi" rather than the nearest town. Runs when AI is
 * on for this app (server/ai/places.ts holds the prompt). Sends each stop's
 * point, the town the offline list found and two small previews. This is the
 * one AI call that sends a location (Harshit's call, 2026-12-15). The offline
 * names stay the fallback: a stop the AI leaves empty keeps its own name.
 */

const MAX_STOPS = 10
const NAME_MAX = 40

export async function namePlacesWithAI(places: Place[], byId: Map<string, Photo>, signal?: AbortSignal): Promise<Place[]> {
  const asked = places.filter((p) => p.geo).slice(0, MAX_STOPS)
  if (!asked.length) return places
  const stops = asked.map((p) => {
    const ids = p.photoIds
    const pick = ids.length <= 2 ? ids : [ids[0], ids[Math.floor(ids.length / 2)]]
    const photos = pick.map((id) => byId.get(id)).filter((x): x is Photo => !!x)
    return { lat: p.geo!.lat, lon: p.geo!.lon, town: p.name, images: photos.map(b64) }
  })
  const out = await callAI<{ stops?: Array<{ name?: unknown; area?: unknown; country?: unknown }>; refused?: boolean }>('places', { stops }, signal)
  if (out.refused) throw new Error('The AI declined to name these places.')
  const clean = (s: unknown) => {
    const t = (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
    return t.length <= NAME_MAX && !/[\p{Extended_Pictographic}#{}]/u.test(t) ? t : ''
  }
  const named = new Map<Place, { name: string; area: string; country: string }>()
  asked.forEach((p, i) => {
    const s = out.stops?.[i]
    named.set(p, { name: clean(s?.name), area: clean(s?.area), country: clean(s?.country) })
  })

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
