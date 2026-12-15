import type { Kind, Moment, Photo } from '../types'
import { KINDS, questionsFor } from '../lib/moment'

/**
 * Optional AI first guess at the details screen: what the set is of, the
 * venue if one is readable in the photos, who was there and the best part.
 * This is the only code in the app that sends anything about the photos off
 * the device, and it runs only after the user has added their own Anthropic
 * API key. It sends a handful of the small grid previews (never the full
 * images, never location) and the time span. The SDK is loaded on first use,
 * so without a key it is never even downloaded.
 */

const KEY_STORE = 'ai.anthropicKey'
const MODEL = 'claude-sonnet-5-5'
/** previews sent per guess, spread across the set */
const MAX_IMAGES = 8

export interface DetailsGuess {
  kind: Kind
  /** a few words on what the model saw, shown under the guess */
  reason: string
  /** a venue or place name read off the photos (a sign, a banner), else '' */
  place: string
  /** one of the who-chips for this kind, else '' */
  who: string
  /** one of the best-part chips for this kind, or a few words of its own, else '' */
  highlight: string
}

export function savedKey(): string {
  try {
    return localStorage.getItem(KEY_STORE) ?? ''
  } catch {
    return ''
  }
}

export function saveKey(key: string) {
  try {
    if (key) localStorage.setItem(KEY_STORE, key)
    else localStorage.removeItem(KEY_STORE)
  } catch {
    /* private mode: the key lasts until the tab closes */
  }
}

/** Every nth photo, so a long set is sampled end to end rather than just its start. */
function spread(photos: Photo[], n: number): Photo[] {
  if (photos.length <= n) return photos
  return Array.from({ length: n }, (_, i) => photos[Math.round((i * (photos.length - 1)) / (n - 1))])
}

/** Every who-chip any kind offers, so one call can answer for whichever kind it picks. */
const ALL_WHO = [...new Set(KINDS.flatMap((kind) => questionsFor(blank(kind)).who))]
function blank(kind: Kind): Moment {
  return { kind, name: '', places: [], located: 0, start: 0, end: 0, who: '', highlight: '', voice: 'warm' }
}

const SYSTEM = `You fill in a first guess for a short form about a set of personal photos, so a social post can be worded to fit. The person will check and correct every answer, so leave a field empty rather than guess wildly.

kind: the single best category.
Categories:
- trip: travel away from home, several places or days, sights and landscapes
- meal: eating or drinking out, plates, a table, a restaurant or cafe
- event: an organised gathering such as a conference, talk, show, match, wedding or meetup
- party: a social celebration such as a birthday, house party or night out
- everyday: anything else, an ordinary day or walk
reason: under ten words on what in the photos decided the kind, describing only what is visible.
place: the name of the venue or place only if it is clearly readable in the photos (a sign, a menu, a banner, a landmark name). Otherwise empty. Never guess a city or venue from looks alone.
who: who the photographer was with, from the people visible. Use one of the allowed values that fits the kind: for trip Partner, Friends, Family or Solo; meal Partner, Friends, Family or Team; event Team, Friends, Colleagues or Solo; party Friends, Family, Team or Mine; everyday Partner, Friends, Family or Solo. Empty if it is not clear.
highlight: the standout moment in two to four plain words, preferring one of these when it fits: trip The views, The food, The people; meal The food, The room, The company; event The demo, The people, The result; party The dancing, The toast, The people; everyday The light, The place, The people. Empty if nothing stands out.`

export async function guessDetailsWithAI(photos: Photo[], apiKey: string, signal?: AbortSignal): Promise<DetailsGuess> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
  const sorted = [...photos].sort((a, b) => a.takenAt - b.takenAt)
  const images = spread(sorted, MAX_IMAGES).map((p) => ({
    type: 'image' as const,
    source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: p.thumb.slice(p.thumb.indexOf(',') + 1) },
  }))
  const hours = Math.max(0, (sorted[sorted.length - 1].takenAt - sorted[0].takenAt) / 3600000)
  const startHour = new Date(sorted[0].takenAt).getHours()

  const res = await client.beta.messages.create(
    {
      model: MODEL,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: KINDS },
              reason: { type: 'string' },
              place: { type: 'string' },
              who: { type: 'string', enum: ['', ...ALL_WHO] },
              highlight: { type: 'string' },
            },
            required: ['kind', 'reason', 'place', 'who', 'highlight'],
            additionalProperties: false,
          },
        },
      },
      messages: [
        {
          role: 'user',
          content: [
            ...images,
            { type: 'text', text: `${sorted.length} photos, taken over about ${hours < 1 ? 'under an hour' : `${Math.round(hours)} hours`}, starting around ${startHour}:00 local time. ${images.length} are shown. Fill in the form for this set.` },
          ],
        },
      ],
    },
    { signal },
  )
  if (res.stop_reason === 'refusal') throw new Error('The AI declined to guess for these photos.')
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
  const out = JSON.parse(text) as Partial<Record<keyof DetailsGuess, string>>
  const kind = KINDS.find((k) => k === out.kind)
  if (!kind) throw new Error('The AI gave an answer the app does not know.')
  const q = questionsFor(blank(kind))
  const clean = (s: string | undefined, max: number) => {
    const t = (s ?? '').trim().replace(/[.!]+$/, '')
    return t.length <= max ? t : ''
  }
  const who = q.who.find((w) => w === out.who) ?? ''
  const hl = clean(out.highlight, 40)
  const highlight = q.highlights.find((h) => h.toLowerCase() === hl.toLowerCase()) ?? hl
  return { kind, reason: clean(out.reason, 120), place: clean(out.place, 60), who, highlight }
}

/** A short, user-facing reason for a failed guess. */
export function aiErrorText(e: unknown): string {
  const status = (e as { status?: number })?.status
  if (status === 401) return 'That key was not accepted. Check it and try again.'
  if (status === 429) return 'Too many requests right now. Try again in a minute.'
  if (status === 529 || (status ?? 0) >= 500) return 'The AI service is busy. Your first guess still stands.'
  if (e instanceof Error && e.name === 'AbortError') return ''
  if (e instanceof Error && /fetch|network/i.test(e.message)) return 'Could not reach the AI service. Check your connection.'
  return e instanceof Error ? e.message : 'The AI guess did not work.'
}
