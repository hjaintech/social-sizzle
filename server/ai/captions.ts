import { BadRequest, type AiRoute } from './types'

/**
 * Quirky words for the last screen: a caption in the chosen voice, and a short
 * line per photo for reel shots and story stickers. The browser sends small
 * JPEG previews and the user's details. Places arrive only as tokens such as
 * {PLACE1}; the browser swaps the real names back in, so no location reaches
 * this server or Anthropic.
 */

const MODEL = 'claude-sonnet-5-5'
const MAX_CAPTION_IMAGES = 8
const MAX_LINES = 20
/** a reel shot can be a collage of up to four photos */
const MAX_PER_LINE = 4
const MAX_IMAGE_CHARS = 300_000
const LINE_MAX = 28

const VOICES = {
  warm: 'Warm: two or three short sentences in the first person, like telling a friend.',
  short: 'Short: one casual line, under ten words.',
  guide: 'Guide: a short intro line, then a few plain lines someone could save and use (where, when, best part), each on its own line. The last line invites people to save it.',
} as const
type Voice = keyof typeof VOICES

const KIND_TEXT: Record<string, string> = { trip: 'a trip', meal: 'a meal out', event: 'an event', party: 'a party', everyday: 'an everyday moment' }

const SYSTEM = `You write words for an Instagram post made from someone's own photo set. The tone is quirky: playful, a little self-aware, dry rather than loud. A wink, not a joke book.

Hard rules:
- Use only the details given and what is plainly visible in the photos. Never invent names of people, dishes, venues, events, cities or anything else that was not given or is not clearly readable in a photo.
- Places are given only as tokens such as {PLACE1} or {AREA}. To mention a place, write its token exactly, with the braces. Never write a place name yourself and never make up a token.
- No hashtags (they are added separately). No quotation marks around the whole text.
- The caption ends with one to three emoji that fit the mood. Lines never use emoji.
- Do not describe people's bodies or looks.
- Write as the person posting. Never talk about the photos, the details or this request (no "in these photos", no remarks that something does not match). If a detail does not fit the photos, leave it out.
- Never mention who was there or any relationship: no partner, friends, family, team, colleagues, crew, "we" or "us". Nothing that points at a person.

caption: the post caption in the requested voice. Keep it generic and casual: a mood or a throwaway one-liner someone would actually post, not a description of what happened or what is in the photos. Do not list dishes, sights or activities. A place token is fine, at most once. Empty when not asked for.
lines: exactly one line per photo marked for lines, in the order they are shown. Each is two to five words, at most ${LINE_MAX} characters, a quirky label for what that photo shows, no full stop at the end. Lines should differ from each other. An empty list when no lines are asked for.`

/** The user's details as the browser sends them: places only as a count of tokens. */
export interface Facts {
  kind: string
  /** what it was in a few words, when the details screen has one */
  label: string
  name: string
  places: number
  area: boolean
  when: string
  who: string
  highlight: string
}

interface Body {
  voice: Voice
  caption: boolean
  captionImages: string[]
  /** one group of previews per line; a reel collage shot has up to four */
  lineImages: string[][]
  facts: Facts
}

export const isImage = (i: unknown) => typeof i === 'string' && i.length < MAX_IMAGE_CHARS && /^[A-Za-z0-9+/=]+$/.test(i)
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\r\n{}]+/g, ' ').trim().slice(0, max) : '')

function parse(raw: unknown): Body {
  const b = raw as Partial<Body> | null
  const voice = b?.voice && b.voice in VOICES ? b.voice : 'warm'
  const captionImages = Array.isArray(b?.captionImages) ? b.captionImages : []
  const lineImages = Array.isArray(b?.lineImages) ? b.lineImages : []
  if (captionImages.length > MAX_CAPTION_IMAGES || !captionImages.every(isImage)) throw new BadRequest(`Send up to ${MAX_CAPTION_IMAGES} base64 JPEG caption images`)
  if (lineImages.length > MAX_LINES || !lineImages.every((g) => Array.isArray(g) && g.length >= 1 && g.length <= MAX_PER_LINE && g.every(isImage))) throw new BadRequest(`Send up to ${MAX_LINES} groups of 1 to ${MAX_PER_LINE} base64 JPEG images`)
  const caption = b?.caption === true
  if (!caption && !lineImages.length) throw new BadRequest('Ask for a caption, lines or both')
  if (!captionImages.length && !lineImages.length) throw new BadRequest('Send at least one image')
  return { voice, caption, captionImages, lineImages, facts: parseFacts(b?.facts) }
}

export function parseFacts(raw: unknown): Facts {
  const f = (raw ?? {}) as Partial<Facts>
  return {
    kind: typeof f.kind === 'string' && f.kind in KIND_TEXT ? f.kind : '',
    label: text(f.label, 30),
    name: text(f.name, 80),
    places: typeof f.places === 'number' ? Math.max(0, Math.min(12, Math.round(f.places))) : 0,
    area: f.area === true,
    when: text(f.when, 60),
    who: text(f.who, 30),
    highlight: text(f.highlight, 60),
  }
}

export function factsText(f: Facts): string {
  const places = Array.from({ length: f.places }, (_, i) => `{PLACE${i + 1}}`)
  const lines = [
    (f.label || f.kind) && `What it was: ${f.label || KIND_TEXT[f.kind]}`,
    f.name && `Its name, as the person typed it: ${f.name}`,
    places.length > 0 && `Places, in order: ${places.join(', ')}`,
    f.area && 'The wider area: {AREA}',
    f.when && `When: ${f.when}`,
    f.highlight && `Best part, in their words: ${f.highlight}`,
  ].filter(Boolean)
  return `Details:\n${lines.join('\n')}`
}

function brief(b: Body): string {
  const ask = `${b.caption ? 'Write the caption.' : 'No caption needed, leave it empty.'} ${b.lineImages.length ? `Write exactly ${b.lineImages.length} lines, one for each photo marked "Photo for line".` : 'No lines needed, return an empty list.'}`
  return `${factsText(b.facts)}\n\nVoice. ${VOICES[b.voice]}\n\n${ask}`
}

export const image = (data: string) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } })

export const captions: AiRoute = async (client, raw) => {
  const b = parse(raw)
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 3000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: {
      effort: 'low',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          properties: { caption: { type: 'string' }, lines: { type: 'array', items: { type: 'string' } } },
          required: ['caption', 'lines'],
          additionalProperties: false,
        },
      },
    },
    messages: [
      {
        role: 'user',
        content: [
          ...b.captionImages.map(image),
          // a reel collage shows several photos at once: all go under one line
          ...b.lineImages.flatMap((g, i) => [{ type: 'text' as const, text: g.length > 1 ? `Photo for line ${i + 1} (${g.length} photos shown together):` : `Photo for line ${i + 1}:` }, ...g.map(image)]),
          { type: 'text' as const, text: brief(b) },
        ],
      },
    ],
  })
  if (res.stop_reason === 'refusal') return { refused: true }
  const out = res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('')
  return JSON.parse(out) as unknown
}
