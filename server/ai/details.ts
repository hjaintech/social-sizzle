import { KINDS, questionsFor } from '../../src/lib/moment'
import type { Kind, Moment } from '../../src/types'
import { BadRequest, type AiRoute } from './types'

/**
 * First guess for the details screen: what the set is of, a venue readable in
 * the photos, who was there and the best part. The browser sends up to sixteen
 * small JPEG previews, spread evenly across the whole set, plus the time span; no location is ever sent.
 */

const MODEL = 'claude-sonnet-5-5'
const MAX_IMAGES = 16
const MAX_IMAGE_CHARS = 300_000

function blank(kind: Kind): Moment {
  return { kind, name: '', places: [], located: 0, start: 0, end: 0, who: '', highlight: '', voice: 'warm' }
}
const ALL_WHO = [...new Set(KINDS.flatMap((kind) => questionsFor(blank(kind)).who))]

const SYSTEM = `You fill in a first guess for a short form about a set of personal photos, so a social post can be worded to fit. The person will check and correct every answer, so leave a field empty rather than guess wildly.

Judge the set as a whole. The previews are spread evenly across everything the person shot, so decide by what most of them show. One or two photos that differ (a single ice cream or coffee on a day of sightseeing) do not change what the set is.

label: what this set is, in one to three plain words, as a person would say it, for example Sightseeing, Beach day, Hill trek, Birthday dinner, Team offsite, Sunday brunch. Base it on the majority of the photos. No emoji, no place names.
kind: the closest of these to the label, for the whole set. It picks the follow-up questions.
- trip: travel away from home, several places or days, sights and landscapes
- meal: eating or drinking out, plates, a table, a restaurant or cafe
- event: an organised gathering such as a conference, talk, show, match, wedding or meetup
- party: a social celebration such as a birthday, house party or night out
- everyday: anything else, an ordinary day or walk
reason: under ten words on what most of the photos show that decided it, describing only what is visible.
place: the name of the venue or place only if it is clearly readable in the photos (a sign, a menu, a banner, a landmark name). Otherwise empty. Never guess a city or venue from looks alone.
who: who the photographer was with, from the people visible. Use one of the allowed values that fits the kind: for trip Partner, Friends, Family or Solo; meal Partner, Friends, Family or Team; event Team, Friends, Colleagues or Solo; party Friends, Family, Team or Mine; everyday Partner, Friends, Family or Solo. Empty if it is not clear.
highlight: the standout moment in two to four plain words, preferring one of these when it fits: trip The views, The food, The people; meal The food, The room, The company; event The demo, The people, The result; party The dancing, The toast, The people; everyday The light, The place, The people. Empty if nothing stands out.`

interface Body {
  images: string[]
  count: number
  hours: number
  startHour: number
}

function parse(body: unknown): Body {
  const b = body as Partial<Body> | null
  const images = b?.images
  if (!Array.isArray(images) || !images.length || images.length > MAX_IMAGES) throw new BadRequest(`Send 1 to ${MAX_IMAGES} images`)
  if (!images.every((i) => typeof i === 'string' && i.length < MAX_IMAGE_CHARS && /^[A-Za-z0-9+/=]+$/.test(i))) throw new BadRequest('Images must be base64 JPEG')
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo)
  return { images, count: Math.round(num(b?.count, images.length, 10000)), hours: num(b?.hours, 0, 24 * 365), startHour: Math.round(num(b?.startHour, 0, 23)) }
}

export const details: AiRoute = async (client, raw) => {
  const b = parse(raw)
  const res = await client.beta.messages.create({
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
            label: { type: 'string' },
            kind: { type: 'string', enum: KINDS },
            reason: { type: 'string' },
            place: { type: 'string' },
            who: { type: 'string', enum: ['', ...ALL_WHO] },
            highlight: { type: 'string' },
          },
          required: ['label', 'kind', 'reason', 'place', 'who', 'highlight'],
          additionalProperties: false,
        },
      },
    },
    messages: [
      {
        role: 'user',
        content: [
          ...b.images.map((data) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } })),
          {
            type: 'text',
            text: `${b.count} photos, taken over about ${b.hours < 1 ? 'under an hour' : `${Math.round(b.hours)} hours`}, starting around ${b.startHour}:00 local time. ${b.images.length} are shown. Fill in the form for this set.`,
          },
        ],
      },
    ],
  })
  if (res.stop_reason === 'refusal') return { refused: true }
  const text = res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('')
  return JSON.parse(text) as unknown
}
