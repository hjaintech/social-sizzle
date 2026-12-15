import type { Kind, Photo } from '../types'
import { KINDS } from '../lib/moment'

/**
 * Optional AI guess at what a photo set is of. This is the only code in the app
 * that sends anything about the photos off the device, and it runs only after
 * the user has added their own Anthropic API key. It sends a handful of the
 * small grid previews (never the full images, never location) and gets back
 * one of the app's kinds. The SDK is loaded on first use, so without a key it
 * is never even downloaded.
 */

const KEY_STORE = 'ai.anthropicKey'
const MODEL = 'claude-opus-5-5'
/** previews sent per guess, spread across the set */
const MAX_IMAGES = 8

export interface KindGuess {
  kind: Kind
  /** a few words on what the model saw, shown under the guess */
  reason: string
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

const SYSTEM = `You sort a set of personal photos into one category so a social post can be worded to fit.
Categories:
- trip: travel away from home, several places or days, sights and landscapes
- meal: eating or drinking out, plates, a table, a restaurant or cafe
- event: an organised gathering such as a conference, talk, show, match, wedding or meetup
- party: a social celebration such as a birthday, house party or night out
- everyday: anything else, an ordinary day or walk
Pick the single best fit. In reason, say in under ten words what in the photos decided it, describing only what is visible.`

export async function guessKindWithAI(photos: Photo[], apiKey: string, signal?: AbortSignal): Promise<KindGuess> {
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
            properties: { kind: { type: 'string', enum: KINDS }, reason: { type: 'string' } },
            required: ['kind', 'reason'],
            additionalProperties: false,
          },
        },
      },
      messages: [
        {
          role: 'user',
          content: [
            ...images,
            { type: 'text', text: `${sorted.length} photos, taken over about ${hours < 1 ? 'under an hour' : `${Math.round(hours)} hours`}, starting around ${startHour}:00 local time. ${images.length} are shown. Which category is this set?` },
          ],
        },
      ],
    },
    { signal },
  )
  if (res.stop_reason === 'refusal') throw new Error('The AI declined to guess for these photos.')
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
  const out = JSON.parse(text) as { kind?: string; reason?: string }
  const kind = KINDS.find((k) => k === out.kind)
  if (!kind) throw new Error('The AI gave an answer the app does not know.')
  return { kind, reason: (out.reason ?? '').trim().replace(/\.$/, '') }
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
