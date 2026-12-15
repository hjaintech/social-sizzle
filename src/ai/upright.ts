import type { Photo } from '../types'

/**
 * Optional AI check for photos stored sideways or upside down with no camera
 * tag to say so, which happens most with overhead shots: a phone held flat
 * over a plate cannot tell which way is up. On-device code can level a
 * horizon but cannot tell which side of a plate faces the diner; a vision
 * model can. Runs only with the user's own Anthropic API key (the same one
 * the kind guess uses), sends only the small grid previews, never the full
 * images and never location, and returns quarter turns only.
 */

const MODEL = 'claude-sonnet-5-5'
/** previews per request; keeps each request small and quick */
const BATCH = 10

const SYSTEM = `You check personal photos for being stored sideways or upside down.
For each photo, give how far it must be turned clockwise to look the way the scene was seen: 0, 90, 180 or 270.
Use clear cues only: people and faces upright, text reading normally, horizons and buildings level with sky on top, glasses and bottles standing up, furniture on the floor.
For an overhead shot of food or a table, put the diner's side at the bottom: cutlery, the plate's front, or the table edge nearest the camera; text on a menu, label or receipt reading normally is the strongest cue.
When there is no clear cue, or the photo already looks right, answer 0. Never turn a photo for style.`

/** Which photos need a turn, as quarter turns clockwise (1 to 3); photos that need none are left out. */
export async function checkUprightWithAI(photos: Photo[], apiKey: string, signal?: AbortSignal): Promise<Map<string, number>> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
  const out = new Map<string, number>()
  for (let at = 0; at < photos.length; at += BATCH) {
    if (signal?.aborted) break
    const batch = photos.slice(at, at + BATCH)
    const content = batch.flatMap((p, i) => [
      { type: 'text' as const, text: `Photo ${i + 1}:` },
      { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: p.thumb.slice(p.thumb.indexOf(',') + 1) } },
    ])
    const res = await client.beta.messages.create(
      {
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
        messages: [{ role: 'user', content: [...content, { type: 'text', text: `${batch.length} photos. For each, how far clockwise must it turn to be upright?` }] }],
      },
      { signal },
    )
    if (res.stop_reason === 'refusal') continue
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
    const parsed = JSON.parse(text) as { photos?: Array<{ photo?: number; turn?: number }> }
    for (const r of parsed.photos ?? []) {
      const p = batch[(r.photo ?? 0) - 1]
      const q = Math.round((r.turn ?? 0) / 90) % 4
      if (p && q > 0) out.set(p.id, q)
    }
  }
  return out
}
