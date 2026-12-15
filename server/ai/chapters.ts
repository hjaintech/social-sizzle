import { factsText, image, isImage, parseFacts } from './captions'
import { BadRequest, type AiRoute } from './types'

/**
 * Names the chapters of a set from what the photos show: a short title for
 * each chapter (story frame labels, reel chapter list) and a sticker for the
 * photo that stands for it on its story frame. The browser sends one to three
 * small previews per chapter, the frame's photo first. Places arrive only as
 * tokens such as {PLACE1}; the browser puts the names back.
 */

const MODEL = 'claude-sonnet-5-5'
const MAX_CHAPTERS = 12
const MAX_PER_CHAPTER = 3

const SYSTEM = `You label the parts of a short Instagram story or reel made from someone's own photo set. Each part is shown with its photos; the first photo of a part is the one on its story frame.

For each part write:
- title: one to three words naming what that part shows, specific to these photos (for example "Clay kitchen", "Pottery shelf", "Folk figures"). Not a generic beat such as Hook, Arriving, Closer, Intro or Ending.
- sticker: two to five quirky, playful words about the first photo of that part, at most 28 characters, no full stop. Dry wit, not loud. Every sticker different, and different from its title.

Hard rules:
- Describe only what is plainly visible, plus the details given. Never invent names of people, dishes, venues, events or cities.
- Places are given only as tokens such as {PLACE1}. To mention a place, write its token exactly, with the braces; use a place in at most one sticker. Never write a place name yourself and never make up a token.
- No emoji, no hashtags, no quotation marks.
- Do not describe people's bodies or looks, and never say who they are or how they relate (no partner, friends, family, team).
- Write as the person posting. Never talk about the photos, the details or this request (no "in these photos", no remarks that something does not match). If a detail does not fit the photos, leave it out.
Return exactly one entry per part, in order.

Also read the whole set once, to choose its music (this is never shown):
- indian: true only if the photos plainly show an Indian setting, such as Indian food, dress, decor, buildings, crafts or festivities.
- moods: one to three of bright, warm, chill, playful, groovy, night, dreamy, epic, folk. Use folk for rustic, village, handmade or traditional scenes.
- energy: how lively the scenes are, from 0 (still, calm) to 1 (wild party).`

interface Body {
  chapters: string[][]
  facts: ReturnType<typeof parseFacts>
}

function parse(raw: unknown): Body {
  const b = raw as { chapters?: unknown; facts?: unknown } | null
  const chapters = b?.chapters
  if (!Array.isArray(chapters) || !chapters.length || chapters.length > MAX_CHAPTERS) throw new BadRequest(`Send 1 to ${MAX_CHAPTERS} chapters`)
  if (!chapters.every((c) => Array.isArray(c) && c.length >= 1 && c.length <= MAX_PER_CHAPTER && c.every(isImage))) {
    throw new BadRequest(`Each chapter needs 1 to ${MAX_PER_CHAPTER} base64 JPEG images`)
  }
  return { chapters: chapters as string[][], facts: parseFacts(b?.facts) }
}

export const chapters: AiRoute = async (client, raw) => {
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
          properties: {
            chapters: {
              type: 'array',
              items: {
                type: 'object',
                properties: { title: { type: 'string' }, sticker: { type: 'string' } },
                required: ['title', 'sticker'],
                additionalProperties: false,
              },
            },
            music: {
              type: 'object',
              properties: {
                indian: { type: 'boolean' },
                moods: { type: 'array', items: { type: 'string', enum: ['bright', 'warm', 'chill', 'playful', 'groovy', 'night', 'dreamy', 'epic', 'folk'] } },
                energy: { type: 'number' },
              },
              required: ['indian', 'moods', 'energy'],
              additionalProperties: false,
            },
          },
          required: ['chapters', 'music'],
          additionalProperties: false,
        },
      },
    },
    messages: [
      {
        role: 'user',
        content: [
          ...b.chapters.flatMap((imgs, i) => [{ type: 'text' as const, text: `Part ${i + 1} of ${b.chapters.length}:` }, ...imgs.map(image)]),
          { type: 'text' as const, text: `${factsText(b.facts)}\n\nLabel all ${b.chapters.length} parts.` },
        ],
      },
    ],
  })
  if (res.stop_reason === 'refusal') return { refused: true }
  const out = res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('')
  return JSON.parse(out) as unknown
}
