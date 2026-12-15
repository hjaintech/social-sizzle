import type { Kind, Photo } from '../types'
import { KINDS, questionsFor } from '../lib/moment'
import { callAI } from './client'

/**
 * AI first guess for the details screen: what the set is of, a venue readable
 * in the photos, who was there and the best part. Sends up to sixteen of the
 * small grid previews and the time span to this app's own server, which asks
 * Claude (server/ai/details.ts). No location and no full-size photo is sent.
 */

const MAX_IMAGES = 16

export interface DetailsGuess {
  kind: Kind
  /** what the set is in a few words, '' when the model gave none */
  label: string
  /** a few words on what the model saw, shown under the guess */
  reason: string
  /** a venue or place name read off the photos (a sign, a banner), else '' */
  place: string
  /** one of the who-chips for this kind, else '' */
  who: string
  /** one of the best-part chips for this kind, or a few words of its own, else '' */
  highlight: string
}

/** Every nth photo, so a long set is sampled end to end rather than just its start. */
function spread(photos: Photo[], n: number): Photo[] {
  if (photos.length <= n) return photos
  return Array.from({ length: n }, (_, i) => photos[Math.round((i * (photos.length - 1)) / (n - 1))])
}

export async function guessDetailsWithAI(photos: Photo[], signal?: AbortSignal): Promise<DetailsGuess> {
  const sorted = [...photos].sort((a, b) => a.takenAt - b.takenAt)
  const out = await callAI<Partial<Record<keyof DetailsGuess | 'refused', string | boolean>>>(
    'details',
    {
      images: spread(sorted, MAX_IMAGES).map((p) => p.thumb.slice(p.thumb.indexOf(',') + 1)),
      count: sorted.length,
      hours: Math.max(0, (sorted[sorted.length - 1].takenAt - sorted[0].takenAt) / 3600000),
      startHour: new Date(sorted[0].takenAt).getHours(),
    },
    signal,
  )
  if (out.refused) throw new Error('The AI declined to guess for these photos.')
  const kind = KINDS.find((k) => k === out.kind)
  if (!kind) throw new Error('The AI gave an answer the app does not know.')
  const q = questionsFor({ kind, name: '', places: [], located: 0, start: 0, end: 0, who: '', highlight: '', voice: 'warm' })
  const clean = (s: unknown, max: number) => {
    const t = (typeof s === 'string' ? s : '').trim().replace(/[.!]+$/, '')
    return t.length <= max ? t : ''
  }
  const hl = clean(out.highlight, 40)
  return {
    kind,
    label: clean(out.label, 30).replace(/^./, (c) => c.toUpperCase()),
    reason: clean(out.reason, 120),
    place: clean(out.place, 60),
    who: q.who.find((w) => w === out.who) ?? '',
    highlight: q.highlights.find((h) => h.toLowerCase() === hl.toLowerCase()) ?? hl,
  }
}
