import { BadRequest, type AiRoute } from './types'

/**
 * Which photos are stored sideways or upside down. The browser sends up to
 * {MAX} small JPEG previews; the answer is a quarter-turn per photo. See
 * src/ai/upright.ts for why this needs a vision model.
 */

const MODEL = 'claude-sonnet-5-5'
const MAX = 10
const MAX_IMAGE_CHARS = 300_000

const SYSTEM = `You check personal photos for being stored sideways or upside down.
For each photo, give how far it must be turned clockwise to look the way the scene was seen: 0, 90, 180 or 270.
Use clear cues only: people and faces upright, text reading normally, horizons and buildings level with sky on top, glasses and bottles standing up, furniture on the floor.
For an overhead shot of food or a table, put the diner's side at the bottom: cutlery, the plate's front, or the table edge nearest the camera; text on a menu, label or receipt reading normally is the strongest cue.
When there is no clear cue, or the photo already looks right, answer 0. Never turn a photo for style.`

export const upright: AiRoute = async (client, raw) => {
  const images = (raw as { images?: unknown } | null)?.images
  if (!Array.isArray(images) || !images.length || images.length > MAX) throw new BadRequest(`Send 1 to ${MAX} images`)
  if (!images.every((i) => typeof i === 'string' && i.length < MAX_IMAGE_CHARS && /^[A-Za-z0-9+/=]+$/.test(i))) throw new BadRequest('Images must be base64 JPEG')
  const content = (images as string[]).flatMap((data, i) => [
    { type: 'text' as const, text: `Photo ${i + 1}:` },
    { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } },
  ])
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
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
            photos: {
              type: 'array',
              items: {
                type: 'object',
                properties: { photo: { type: 'integer' }, turn: { type: 'integer', enum: [0, 90, 180, 270] } },
                required: ['photo', 'turn'],
                additionalProperties: false,
              },
            },
          },
          required: ['photos'],
          additionalProperties: false,
        },
      },
    },
    messages: [{ role: 'user', content: [...content, { type: 'text', text: `${images.length} photos. For each, how far clockwise must it turn to be upright?` }] }],
  })
  if (res.stop_reason === 'refusal') return { photos: [] }
  const text = res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('')
  return JSON.parse(text) as unknown
}
