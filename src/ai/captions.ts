import type { Moment, Photo, Voice } from '../types'
import { KIND_LABEL, areaName, dayCount, dayPart, placeNames, whenText } from '../lib/moment'

/**
 * Optional AI writing for the last screen: a quirky caption in the chosen
 * voice, and a short line for each photo that goes on screen (reel shots and
 * story stickers). Runs only with the user's own Anthropic key, like the
 * details guess. It sends small grid previews and the details the user gave,
 * never full images and never a location: place names go out as tokens such
 * as {PLACE1} and are put back here, on the device. The template caption in
 * src/lib/caption.ts stays the default and the fallback.
 */

const MODEL = 'claude-sonnet-5-5'
/** previews sent to write the caption alone, spread across the set */
const CAPTION_IMAGES = 8
/** previews sent when each one needs its own line */
const MAX_LINE_IMAGES = 24
/** fits one sticker at export size */
const LINE_MAX = 28

export interface AiWords {
  caption: string
  /** one per photo asked for, same order; '' where the AI gave nothing usable */
  lines: string[]
}

const VOICE_BRIEF: Record<Voice, string> = {
  warm: 'Warm: two or three short sentences in the first person, like telling a friend.',
  short: 'Short: one line, under twelve words.',
  guide: 'Guide: a short intro line, then a few plain lines someone could save and use (where, when, best part), each on its own line. The last line invites people to save it.',
}

const SYSTEM = `You write words for an Instagram post made from someone's own photo set. The tone is quirky: playful, a little self-aware, dry rather than loud. A wink, not a joke book.

Hard rules:
- Use only the details given and what is plainly visible in the photos. Never invent names of people, dishes, venues, events, cities or anything else that was not given or is not clearly readable in a photo.
- Places are given only as tokens such as {PLACE1} or {AREA}. To mention a place, write its token exactly, with the braces. Never write a place name yourself and never make up a token.
- No emoji. No hashtags (they are added separately). No quotation marks around the whole text.
- Do not describe people's bodies or looks.

caption: the post caption in the requested voice. Empty when not asked for.
lines: exactly one line per photo marked for lines, in the order they are shown. Each is two to five words, at most ${LINE_MAX} characters, a quirky label for what that photo shows, no full stop at the end. Lines should differ from each other. An empty list when no lines are asked for.`

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu

function preview(p: Photo) {
  return {
    type: 'image' as const,
    source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: p.thumb.slice(p.thumb.indexOf(',') + 1) },
  }
}

function spread(photos: Photo[], n: number): Photo[] {
  if (photos.length <= n) return photos
  return Array.from({ length: n }, (_, i) => photos[Math.round((i * (photos.length - 1)) / (n - 1))])
}

/** The details as the AI sees them: places swapped for tokens it must echo back. */
function brief(m: Moment, voice: Voice) {
  const tokens = new Map<string, string>()
  const names = placeNames(m)
  names.forEach((n, i) => tokens.set(`{PLACE${i + 1}}`, n))
  const area = areaName(m)
  if (area && !names.includes(area)) tokens.set('{AREA}', area)
  const tokenFor = (name: string) => [...tokens].find(([, v]) => v === name)?.[0] ?? ''
  const days = dayCount(m)
  const facts = [
    m.kind && `What it was: ${KIND_LABEL[m.kind].toLowerCase()}`,
    m.name.trim() && `Its name, as the person typed it: ${m.name.trim()}`,
    names.length > 0 && `Places, in order: ${names.map(tokenFor).join(', ')}`,
    tokens.has('{AREA}') && 'The wider area: {AREA}',
    `When: ${whenText(m)}, ${days > 1 ? `${days} days` : dayPart(m.start).toLowerCase()}`,
    m.who && `Who with: ${m.who}`,
    m.highlight.trim() && `Best part, in their words: ${m.highlight.trim()}`,
  ].filter(Boolean)
  return { tokens, text: `Details:\n${facts.join('\n')}\n\nVoice. ${VOICE_BRIEF[voice]}` }
}

/** Puts place names back and drops stray emoji and hashtags. Text with an unknown token, or too long, comes back empty. */
function finish(s: string, tokens: Map<string, string>, max: number, keepLines: boolean): string {
  let out = s
  for (const [t, name] of tokens) out = out.split(t).join(name)
  // a token it made up would leave a hole in the sentence: drop the whole text
  if (/\{[A-Za-z0-9_ ]+\}/.test(out)) return ''
  out = out
    .replace(EMOJI, '')
    .replace(/(^|\s)#\w+/g, '$1')
  out = keepLines
    ? out
        .split('\n')
        .map((l) => l.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : out.replace(/\s+/g, ' ').trim()
  out = out.replace(/\s+([,.!?])/g, '$1').replace(/^["']|["']$/g, '')
  return out.length <= max ? out : ''
}

/**
 * Writes the caption and per-photo lines in one call. `forCaption` are the
 * photos the post is made of; `forLines` are the photos that each need a line
 * on screen, one group per line (empty when the format has none).
 */
export async function writeWordsWithAI(
  m: Moment,
  voice: Voice,
  opts: { caption: boolean; forCaption: Photo[]; forLines: Photo[][] },
  apiKey: string,
  signal?: AbortSignal,
): Promise<AiWords> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
  const lineShots = opts.forLines.slice(0, MAX_LINE_IMAGES)
  const lineIds = new Set(lineShots.flat().map((p) => p.id))
  // the line photos double as caption context; top up with a spread of the rest
  const extra = opts.caption ? spread(opts.forCaption.filter((p) => !lineIds.has(p.id)), Math.max(0, CAPTION_IMAGES - lineIds.size)) : []
  const { tokens, text } = brief(m, voice)

  const content = [
    ...extra.flatMap((p) => [preview(p)]),
    // a split reel shot shows two photos at once: both go under one line
    ...lineShots.flatMap((shot, i) => [{ type: 'text' as const, text: shot.length > 1 ? `Photo for line ${i + 1} (two photos shown together):` : `Photo for line ${i + 1}:` }, ...shot.map(preview)]),
    {
      type: 'text' as const,
      text: `${text}\n\n${opts.caption ? 'Write the caption.' : 'No caption needed, leave it empty.'} ${lineShots.length ? `Write exactly ${lineShots.length} lines, one for each photo marked "Photo for line".` : 'No lines needed, return an empty list.'}`,
    },
  ]

  const res = await client.beta.messages.create(
    {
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
              caption: { type: 'string' },
              lines: { type: 'array', items: { type: 'string' } },
            },
            required: ['caption', 'lines'],
            additionalProperties: false,
          },
        },
      },
      messages: [{ role: 'user', content }],
    },
    { signal },
  )
  if (res.stop_reason === 'refusal') throw new Error('The AI declined to write for these photos.')
  const raw = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
  const out = JSON.parse(raw) as { caption?: unknown; lines?: unknown }
  const caption = opts.caption && typeof out.caption === 'string' ? finish(out.caption, tokens, 600, voice === 'guide') : ''
  if (opts.caption && !caption) throw new Error('The AI caption did not come out right. The written one still stands.')
  const given = Array.isArray(out.lines) ? out.lines : []
  const lines = opts.forLines.map((_, i) => (typeof given[i] === 'string' ? finish(given[i] as string, tokens, LINE_MAX, false).replace(/[.]+$/, '') : ''))
  return { caption, lines }
}
