import { drawFramed, drawOverlay } from './render'
import { frame, type Framable, type Framing } from './frame'

export const SLIDE_W = 1080
/** outer margin and the gap between photos, at export size */
const MARGIN = 44
const GAP = 18
/** a photo edge this close to a slide edge is moved onto it, so no slide starts with a sliver */
const SNAP = 110
const MIN_COL = 180
const MAX_SLIDES = 10

export interface Tile {
  id: string
  x: number
  y: number
  w: number
  h: number
  framing: Framing
}

/**
 * One wide collage, cut into slides. Swiping across the carousel moves along
 * it, and photos that straddle a cut carry over from one slide to the next.
 * The first tile is the cover: the strongest shot, alone on slide 1.
 */
export interface Collage {
  slideW: number
  slideH: number
  slides: number
  tiles: Tile[]
}

type Item = Framable & { id: string }

/** Keeps photo shapes within what still reads well as a tile. */
function aspectOf(p: Framable): number {
  return Math.max(0.6, Math.min(1.8, p.width / p.height))
}

/**
 * Lays out the photos, cover first then in story order, in columns of two
 * stacked photos with the odd one out standing alone. The columns
 * are then stretched evenly so the strip ends on a whole number of slides.
 */
export function layoutCollage(photos: Item[], slideH: number): Collage {
  const innerH = slideH - 2 * MARGIN
  const [hero, ...rest] = photos
  const tiles: Tile[] = []
  if (!hero) return { slideW: SLIDE_W, slideH, slides: 0, tiles }

  // group into columns of two, one above the other, so each slide holds three
  // or four photos; with an odd count, one portrait (or the last photo) stands
  // alone as a tall feature
  const cols: Item[][] = []
  const portrait = rest.findIndex((p) => aspectOf(p) < 0.95)
  const solo = rest.length % 2 ? (portrait >= 0 ? portrait : rest.length - 1) : -1
  const paired = rest.filter((_, i) => i !== solo)
  for (let i = 0; i < paired.length; i += 2) {
    // the feature goes back in at its place in the story
    if (solo >= 0 && rest.indexOf(paired[i]) > solo && !cols.some((c) => c[0] === rest[solo])) cols.push([rest[solo]])
    cols.push(paired.slice(i, i + 2))
  }
  if (solo >= 0 && !cols.some((c) => c[0] === rest[solo])) cols.push([rest[solo]])
  const natural = cols.map((c) => (innerH - (c.length - 1) * GAP) / c.reduce((s, p) => s + 1 / aspectOf(p), 0))
  const sum = natural.reduce((s, w) => s + w, 0)

  // pick the slide count that stretches the columns the least
  let stripSlides = 0
  if (cols.length) {
    let bestErr = Infinity
    for (let n = 1; n <= MAX_SLIDES - 1; n++) {
      const room = n * SLIDE_W - GAP / 2 - MARGIN - (cols.length - 1) * GAP
      if (room < cols.length * MIN_COL) continue
      const err = Math.abs(Math.log(room / sum))
      if (err < bestErr) {
        bestErr = err
        stripSlides = n
      }
    }
    if (!stripSlides) stripSlides = MAX_SLIDES - 1
  }
  const slides = 1 + stripSlides

  const heroW = stripSlides ? SLIDE_W - MARGIN - GAP / 2 : SLIDE_W - 2 * MARGIN
  const heroTile = { id: hero.id, x: MARGIN, y: MARGIN, w: heroW, h: innerH }

  const room = stripSlides * SLIDE_W - GAP / 2 - MARGIN - (cols.length - 1) * GAP
  const widths = natural.map((w) => (w * room) / sum)
  // move gaps that land just beside a cut onto the cut
  for (let k = 2; k < slides; k++) {
    const cut = k * SLIDE_W
    let x = SLIDE_W + GAP / 2
    for (let j = 0; j < widths.length - 1; j++) {
      const gapMid = x + widths[j] + GAP / 2
      const d = cut - gapMid
      if (Math.abs(d) > 0.5 && Math.abs(d) < SNAP && widths[j] + d >= MIN_COL && widths[j + 1] - d >= MIN_COL) {
        widths[j] += d
        widths[j + 1] -= d
        break
      }
      x += widths[j] + GAP
    }
  }

  const raw: Array<{ id: string; x: number; y: number; w: number; h: number; p: Item }> = [{ ...heroTile, p: hero }]
  let x = SLIDE_W + GAP / 2
  cols.forEach((c, j) => {
    const inv = c.reduce((s, p) => s + 1 / aspectOf(p), 0)
    let y = MARGIN
    const free = innerH - (c.length - 1) * GAP
    c.forEach((p, i) => {
      const h = i === c.length - 1 ? MARGIN + innerH - y : (free * (1 / aspectOf(p))) / inv
      raw.push({ id: p.id, x, y, w: widths[j], h, p })
      y += h + GAP
    })
    x += widths[j] + GAP
  })

  raw.forEach((t, i) => {
    const avoid: number[] = []
    for (let k = 1; k < slides; k++) {
      const cut = k * SLIDE_W
      if (cut > t.x && cut < t.x + t.w) avoid.push((cut - t.x) / t.w)
    }
    // the cover keeps a landscape hero whole rather than cutting it to a tall slide
    tiles.push({ id: t.id, x: t.x, y: t.y, w: t.w, h: t.h, framing: frame(t.p, t.w / t.h, { avoid, allowFit: i === 0 }) })
  })
  return { slideW: SLIDE_W, slideH, slides, tiles }
}

export const PAPER = '#fff4e6'

/**
 * Draws the collage at `scale`, starting `fromX` pixels in (export units).
 * Exporting draws one slide at a time; the preview draws the whole strip.
 */
export function drawCollage(
  ctx: CanvasRenderingContext2D,
  c: Collage,
  imgs: Map<string, CanvasImageSource & { width: number; height: number }>,
  opts: { title?: string; scale?: number; fromX?: number; width?: number } = {},
) {
  const scale = opts.scale ?? 1
  const fromX = opts.fromX ?? 0
  const width = opts.width ?? c.slides * c.slideW
  ctx.save()
  ctx.scale(scale, scale)
  ctx.translate(-fromX, 0)
  ctx.fillStyle = PAPER
  ctx.fillRect(fromX, 0, width, c.slideH)
  c.tiles.forEach((t, i) => {
    if (t.x > fromX + width || t.x + t.w < fromX) return
    const img = imgs.get(t.id)
    if (img) drawFramed(ctx, img, t.framing, t.x, t.y, t.w, t.h)
    if (i === 0 && opts.title) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(t.x, t.y, t.w, t.h)
      ctx.clip()
      ctx.translate(t.x, t.y)
      drawOverlay(ctx, t.w, t.h, { title: opts.title })
      ctx.restore()
    }
  })
  ctx.restore()
}
