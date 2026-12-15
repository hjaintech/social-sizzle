import { callAI } from './client'
import type { Photo } from '../types'

/**
 * Optional AI check for photos stored sideways or upside down with no camera
 * tag to say so, which happens most with overhead shots: a phone held flat
 * over a plate cannot tell which way is up. On-device code can level a
 * horizon but cannot tell which side of a plate faces the diner; a vision
 * model can. Runs when AI is on for this app (server/ai/upright.ts holds the
 * prompt and the key), sends only the small grid previews, never the full
 * images and never location, and returns quarter turns only.
 */

/** previews per request; keeps each request small and quick */
const BATCH = 10

/** Which photos need a turn, as quarter turns clockwise (1 to 3); photos that need none are left out. */
export async function checkUprightWithAI(photos: Photo[], signal?: AbortSignal): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (let at = 0; at < photos.length; at += BATCH) {
    if (signal?.aborted) break
    const batch = photos.slice(at, at + BATCH)
    let parsed: { photos?: Array<{ photo?: number; turn?: number }> }
    try {
      parsed = await callAI('upright', { images: batch.map((p) => p.thumb.slice(p.thumb.indexOf(',') + 1)) }, signal)
    } catch (e) {
      // one failed batch leaves those photos as they are; the rest are still checked
      if (signal?.aborted) throw e
      continue
    }
    for (const r of parsed.photos ?? []) {
      const p = batch[(r.photo ?? 0) - 1]
      const q = Math.round((r.turn ?? 0) / 90) % 4
      if (p && q > 0) out.set(p.id, q)
    }
  }
  return out
}
