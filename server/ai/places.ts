import { BadRequest, type AiRoute } from './types'

/**
 * Names each stop of a set from where its photos were taken and what they
 * show. The browser sends, per stop, the GPS point (rounded to about 10 m),
 * the town the offline list found there (may be empty) and up to three small
 * previews, scenery before people. A set with no GPS comes as one stop with
 * no point and up to six previews, to be named from the pictures alone.
 * Sending location here is Harshit's call (2026-12-15); it is the only route
 * that receives one.
 */

const MODEL = 'claude-sonnet-5-5'
const MAX_STOPS = 10
const MAX_IMAGES_PER_STOP = 6
const MAX_IMAGES = 30
const MAX_IMAGE_CHARS = 300_000

const SYSTEM = `You name the places where a set of personal photos was taken, so a social post can say where it was. The person checks every answer, and a wrong name would end up in their post, so only give a name you are sure of.

You get one entry per stop, in the order they were visited. Each has the GPS point where the photos were taken (or none, when the camera did not record it), the nearest town from an offline map (it may be empty, and it can be a bigger town nearby rather than the exact spot), and a few photos from that stop.

Look closely at the photos for anything that identifies the place on its own: a monument, temple, fort, palace, bridge, tower, skyline, a famous lake, mountain, waterfall or beach, a distinctive building, or a name written on a sign, menu, banner or ticket. Ignore the people in them.

name: the name people would use to tag the photos: the most specific well-known place that the photos and the GPS point together support. That can be a landmark, beach, lake, valley, viewpoint, old quarter or neighbourhood, or a venue such as a restaurant, cafe or stadium when its name is readable in the photos or it is a well-known venue at that exact point. Add the neighbourhood after a venue when it helps, as in "Toit, Indiranagar". With a GPS point, the photos must fit it: a landmark you recognise only counts if it stands at or near that point. Without a GPS point, name a place only when the photos show something you recognise with certainty (the Taj Mahal, Pangong Lake, Marine Drive) or a readable name; generic scenery such as a beach, a hill or a street gets no name. If you are not sure of anything more specific, give the town from the offline map unchanged. If that town is empty and there is a GPS point, give the town or locality there only if you are sure of it; else empty. Never make up a venue, and never name a place the photos contradict. At most 40 characters, no emoji.
area: the state or province for India, the USA, Canada, Australia, Brazil, Mexico and the United Kingdom (England, Scotland, Wales, Northern Ireland); else the country. Empty if unsure.
country: the country, in English, short form (India, USA, UAE, United Kingdom). Empty if unsure.`

interface Stop {
  lat?: number
  lon?: number
  town: string
  images: string[]
}

function parse(body: unknown): Stop[] {
  const stops = (body as { stops?: unknown } | null)?.stops
  if (!Array.isArray(stops) || !stops.length || stops.length > MAX_STOPS) throw new BadRequest(`Send 1 to ${MAX_STOPS} stops`)
  const out: Stop[] = stops.map((raw) => {
    const s = raw as Partial<Stop> | null
    const lat = s?.lat
    const lon = s?.lon
    const hasPoint = lat !== undefined || lon !== undefined
    if (hasPoint && (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180)) throw new BadRequest('A stop needs both lat and lon, or neither')
    const images = Array.isArray(s?.images) ? s.images : []
    if (images.length > MAX_IMAGES_PER_STOP || !images.every((i) => typeof i === 'string' && i.length < MAX_IMAGE_CHARS && /^[A-Za-z0-9+/=]+$/.test(i))) throw new BadRequest('Images must be base64 JPEG')
    const town = typeof s?.town === 'string' ? s.town.slice(0, 80) : ''
    return hasPoint ? { lat: Math.round(lat! * 1e4) / 1e4, lon: Math.round(lon! * 1e4) / 1e4, town, images } : { town, images }
  })
  if (out.reduce((n, s) => n + s.images.length, 0) > MAX_IMAGES) throw new BadRequest(`Send at most ${MAX_IMAGES} images`)
  if (out.every((s) => !s.images.length && s.lat === undefined)) throw new BadRequest('Send a GPS point or a photo')
  return out
}

export const places: AiRoute = async (client, raw) => {
  const stops = parse(raw)
  const content = stops.flatMap((s, i) => [
    {
      type: 'text' as const,
      text: `Stop ${i + 1}: ${s.lat === undefined ? 'no GPS point' : `GPS ${s.lat}, ${s.lon}`}. Offline map: ${s.town || '(nothing)'}.${s.images.length ? ' Photos:' : ''}`,
    },
    ...s.images.map((data) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } })),
  ])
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
            stops: {
              type: 'array',
              items: {
                type: 'object',
                properties: { name: { type: 'string' }, area: { type: 'string' }, country: { type: 'string' } },
                required: ['name', 'area', 'country'],
                additionalProperties: false,
              },
            },
          },
          required: ['stops'],
          additionalProperties: false,
        },
      },
    },
    messages: [{ role: 'user', content: [...content, { type: 'text', text: `Name all ${stops.length} stops, in order.` }] }],
  })
  if (res.stop_reason === 'refusal') return { refused: true }
  const text = res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('')
  return JSON.parse(text) as unknown
}
