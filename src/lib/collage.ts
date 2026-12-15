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

/** The post's photos: the carousel picks, strongest first, leaving video stills out when there are photos. */
export function postPicks(ids: string[], isClip: (id: string) => boolean): string[] {
  const still = ids.filter((id) => !isClip(id))
  return (still.length ? still : ids).slice(0, POST_MAX)
}

/** Most photos one post collage holds before each gets too small to read. */
export const POST_MAX = 9
const POST_ROW_MAX = 4
/** a tile may be at most about twice as wide, or tall, as the photo's own shape */
const MAX_CUT = Math.log(2.1)

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface ArrangeOptions {
  margin: number
  gap: number
  /** most photos side by side in one row */
  rowMax: number
  /** a tile narrower or shorter than this is too small to read */
  minSide: number
  /** also try columns (photos stacked, columns side by side), for a tall frame */
  columns?: boolean
}

/**
 * Places photos of these shapes (width over height), in order, in a w x h
 * frame. Every way of splitting them into rows is tried, as an even grid and
 * as rows shaped by the photos (and the same in columns, when asked). The
 * winner gives every photo about the same space, then crops least. The score
 * is per photo: lower is better, past 10 something had to be cut too hard.
 */
export function arrange(shapes: number[], w: number, h: number, o: ArrangeOptions): { rects: Rect[]; score: number } {
  const n = shapes.length
  if (!n) return { rects: [], score: 0 }
  const asp = shapes.map((a) => Math.max(0.6, Math.min(1.8, a)))

  /** rows across a W x H box, for photos of shapes `a` */
  const place = (rows: number[], even: boolean, a: number[], W: number, H: number): Rect[] => {
    const innerW = W - 2 * o.margin
    const innerH = H - 2 * o.margin
    const room = innerH - (rows.length - 1) * o.gap
    const natural: number[] = []
    let at = 0
    for (const k of rows) {
      let sum = 0
      for (let i = at; i < at + k; i++) sum += even ? 1 : a[i]
      natural.push(even ? 1 : (innerW - (k - 1) * o.gap) / sum)
      at += k
    }
    const total = natural.reduce((x, y) => x + y, 0)
    const out: Rect[] = []
    let y = o.margin
    at = 0
    rows.forEach((k, r) => {
      const th = r === rows.length - 1 ? o.margin + innerH - y : (natural[r] * room) / total
      let sum = 0
      for (let i = at; i < at + k; i++) sum += even ? 1 : a[i]
      let x = o.margin
      for (let i = at; i < at + k; i++) {
        const tw = i === at + k - 1 ? o.margin + innerW - x : ((innerW - (k - 1) * o.gap) * (even ? 1 : a[i])) / sum
        out.push({ x, y, w: tw, h: th })
        x += tw + o.gap
      }
      y += th + o.gap
      at += k
    })
    return out
  }

  let best: Rect[] = place([n], true, asp, w, h)
  let bestScore = Infinity
  const consider = (rects: Rect[]) => {
    if (rects.some((r) => r.w < o.minSide || r.h < o.minSide)) return
    // how much each photo is cropped to fit its tile; past about half, a
    // subject no longer fits, so such layouts only win when nothing else does
    const cuts = rects.map((r, i) => Math.abs(Math.log(r.w / r.h / asp[i])))
    const crop = cuts.reduce((x, y) => x + y, 0) / n + (Math.max(...cuts) > MAX_CUT ? 10 : 0)
    // every photo should get about the same space
    const areas = rects.map((r) => r.w * r.h)
    const spread = Math.log(Math.max(...areas) / Math.min(...areas))
    const score = crop + 1.5 * spread
    if (score < bestScore) {
      bestScore = score
      best = rects
    }
  }
  // a bitmask over the n-1 gaps between photos: a set bit starts a new row
  for (let mask = 0; mask < 1 << (n - 1); mask++) {
    const rows: number[] = []
    let start = 0
    for (let i = 1; i <= n; i++) {
      if (i === n || mask & (1 << (i - 1))) {
        rows.push(i - start)
        start = i
      }
    }
    if (rows.some((k) => k > o.rowMax)) continue
    for (const even of [true, false]) {
      consider(place(rows, even, asp, w, h))
      // columns are rows of the frame turned on its side
      if (o.columns && rows.length > 1) {
        consider(place(rows, even, asp.map((a) => 1 / a), h, w).map((r) => ({ x: r.y, y: r.x, w: r.h, h: r.w })))
      }
    }
  }
  return { rects: best, score: bestScore }
}

/**
 * Many photos in one 4:5 post, in rows, in order, each given about the same space.
 */
export function layoutPost(photos: Item[], w = SLIDE_W, h = 1350): Collage {
  const list = photos.slice(0, POST_MAX)
  if (!list.length) return { slideW: w, slideH: h, slides: 1, tiles: [] }
  const { rects } = arrange(list.map((p) => p.width / p.height), w, h, { margin: MARGIN, gap: GAP, rowMax: POST_ROW_MAX, minSide: 140 })
  const tiles = rects.map((r, i) => ({ id: list[i].id, ...r, framing: frame(list[i], r.w / r.h) }))
  return { slideW: w, slideH: h, slides: 1, tiles }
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
