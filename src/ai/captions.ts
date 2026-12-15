import type { Moment, Photo, Voice } from '../types'
import { areaName, dayCount, dayPart, placeNames, whenText } from '../lib/moment'
import { callAI } from './client'

/**
 * AI writing for the last screen: a quirky caption in the chosen voice, and a
 * short line for each photo that goes on screen (reel shots and story
 * stickers). Runs when AI is on for this app; server/ai/captions.ts holds the
 * prompt and the key. It sends small grid previews and the details the user
 * gave, never full images and never a location: place names go out as tokens
 * such as {PLACE1} and are put back here, on the device. The template caption
 * in src/lib/caption.ts stays the default and the fallback.
 */

/** previews sent to write the caption, spread across the set */
const CAPTION_IMAGES = 8
/** lines asked for at most; later shots keep no line */
const MAX_LINES = 20
/** photos per line: a reel collage shot has up to four */
const MAX_PER_LINE = 4
/** fits one sticker at export size */
const LINE_MAX = 28

export interface AiWords {
  caption: string
  /** one per photo group asked for, same order; '' where the AI gave nothing usable */
  lines: string[]
}

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu

export const b64 = (p: Photo) => p.thumb.slice(p.thumb.indexOf(',') + 1)

function spread(photos: Photo[], n: number): Photo[] {
  if (n <= 0) return []
  if (photos.length <= n) return photos
  if (n === 1) return [photos[0]]
  return Array.from({ length: n }, (_, i) => photos[Math.round((i * (photos.length - 1)) / (n - 1))])
}

/** Place names become tokens; the map to put them back never leaves the device. */
export function placeTokens(m: Moment) {
  const tokens = new Map<string, string>()
  const names = placeNames(m)
  names.forEach((n, i) => tokens.set(`{PLACE${i + 1}}`, n))
  const area = areaName(m)
  if (area && !names.includes(area)) tokens.set('{AREA}', area)
  return { tokens, places: names.length, area: tokens.has('{AREA}') }
}

/** Puts place names back and drops hashtags, and emoji unless asked to keep them (captions keep theirs). Text with an unknown token, or too long, comes back empty. */
export function finish(s: string, tokens: Map<string, string>, max: number, keepLines: boolean, emoji = false): string {
  let out = s
  for (const [t, name] of tokens) out = out.split(t).join(name)
  // a token it made up would leave a hole in the sentence: drop the whole text
  if (/\{[A-Za-z0-9_ ]+\}/.test(out)) return ''
  if (!emoji) out = out.replace(EMOJI, '')
  out = out.replace(/(^|\s)#\w+/g, '$1')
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

/** The details sent with every AI writing request: places only as a count of tokens. */
export function factsOf(m: Moment) {
  const { places, area } = placeTokens(m)
  const days = dayCount(m)
  return {
    kind: m.kind ?? '',
    label: (m.label ?? '').trim(),
    name: m.name.trim(),
    places,
    area,
    when: `${whenText(m)}, ${days > 1 ? `${days} days` : dayPart(m.start).toLowerCase()}`,
    // who was there is never sent: captions must not point at a person
    who: '',
    highlight: m.highlight.trim(),
  }
}

/**
 * Writes the caption and per-photo lines in one call. `forCaption` are the
 * photos the post is made of; `forLines` are the photos that each need a line
 * on screen, one group per line (empty when the format has none).
 */
export async function writeWordsWithAI(m: Moment, voice: Voice, opts: { caption: boolean; forCaption: Photo[]; forLines: Photo[][] }, signal?: AbortSignal): Promise<AiWords> {
  const lineShots = opts.forLines.slice(0, MAX_LINES).map((g) => g.slice(0, MAX_PER_LINE))
  const lineIds = new Set(lineShots.flat().map((p) => p.id))
  // the line photos double as caption context; top up with a spread of the rest
  const extra = opts.caption ? spread(opts.forCaption.filter((p) => !lineIds.has(p.id)), CAPTION_IMAGES - Math.min(CAPTION_IMAGES, lineIds.size)) : []
  const { tokens } = placeTokens(m)

  const out = await callAI<{ caption?: unknown; lines?: unknown; refused?: boolean }>(
    'captions',
    {
      voice,
      caption: opts.caption,
      captionImages: extra.map(b64),
      lineImages: lineShots.map((g) => g.map(b64)),
      facts: factsOf(m),
    },
    signal,
  )
  if (out.refused) throw new Error('The AI declined to write for these photos.')
  const caption = opts.caption && typeof out.caption === 'string' ? finish(out.caption, tokens, 600, voice === 'guide', true) : ''
  if (opts.caption && !caption) throw new Error('The AI caption did not come out right. The written one still stands.')
  const given = Array.isArray(out.lines) ? out.lines : []
  const lines = opts.forLines.map((_, i) => (typeof given[i] === 'string' ? finish(given[i] as string, tokens, LINE_MAX, false).replace(/[.]+$/, '') : ''))
  return { caption, lines }
}
