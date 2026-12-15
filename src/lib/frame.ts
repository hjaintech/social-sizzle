import type { Photo, Saliency } from '../types'

/** The parts of a photo framing needs. */
export type Framable = Pick<Photo, 'width' | 'height'> & { f: { saliency: Saliency } }

export interface Framing {
  /**
   * cover: the crop fills the box.
   * fit: the whole photo sits inside the box, on a soft blurred fill of itself,
   * so nothing is cut and a landscape stays landscape.
   */
  mode: 'cover' | 'fit'
  /** the part of the photo shown, as fractions of its width and height */
  crop: { x: number; y: number; w: number; h: number }
  /** share of the photo's subject inside the crop, 0 to 1 */
  kept: number
}

export interface FrameOptions {
  /** may the photo be fitted whole instead of cropped */
  allowFit?: boolean
  /** vertical lines to keep the subject off, as fractions of the box width (carousel seams) */
  avoid?: number[]
}

/** Below this share of the subject in the crop, a fitted frame is used instead. */
const MIN_KEPT = 0.82
const STEPS = 64

const FULL = { x: 0, y: 0, w: 1, h: 1 }

function orientation(aspect: number): -1 | 0 | 1 {
  return aspect < 0.9 ? -1 : aspect > 1.1 ? 1 : 0
}

/**
 * Chooses how to show `photo` in a box of `aspect` (width over height).
 * The crop slides to hold as much of the subject as it can, so a person near a
 * corner is kept rather than cut. When the box and the photo face different
 * ways, or the best crop still loses part of the subject, and fitting is
 * allowed, the whole photo is shown instead.
 */
export function frame(photo: Framable, aspect: number, opts: FrameOptions = {}): Framing {
  const a = photo.width / photo.height
  const sal = photo.f.saliency
  const flip = orientation(a) * orientation(aspect) < 0
  if (Math.abs(a - aspect) / aspect < 0.02) return { mode: 'cover', crop: FULL, kept: 1 }

  const across = aspect < a // the crop slides left and right
  const n = across ? sal.cols : sal.rows
  const mass = new Float64Array(n)
  for (let y = 0; y < sal.rows; y++) {
    for (let x = 0; x < sal.cols; x++) mass[across ? x : y] += sal.data[y * sal.cols + x]
  }
  const prefix = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + mass[i]
  const total = prefix[n]
  // mass in [0, t), t in cells, linear inside a cell
  const F = (t: number) => {
    const c = Math.max(0, Math.min(n, t))
    const i = Math.min(n - 1, Math.floor(c))
    return prefix[i] + (c - i) * mass[i]
  }
  const frac = across ? aspect / a : a / aspect
  const len = frac * n
  let best = (n - len) / 2
  let bestScore = -Infinity
  if (total > 1e-6) {
    for (let s = 0; s <= STEPS; s++) {
      const o = ((n - len) * s) / STEPS
      let score = (F(o + len) - F(o)) / total
      // a light pull to the middle, to break ties on busy frames
      score -= 0.04 * Math.abs((o + len / 2) / n - 0.5)
      if (across && opts.avoid) {
        const band = 0.05 * len
        for (const f of opts.avoid) {
          const at = o + f * len
          score -= 1.5 * ((F(at + band) - F(at - band)) / total)
        }
      }
      if (score > bestScore) {
        bestScore = score
        best = o
      }
    }
  }
  const kept = total > 1e-6 ? (F(best + len) - F(best)) / total : 1
  if (opts.allowFit && (flip || kept < MIN_KEPT)) return { mode: 'fit', crop: FULL, kept: 1 }
  const start = best / n
  return {
    mode: 'cover',
    crop: across ? { x: start, y: 0, w: frac, h: 1 } : { x: 0, y: start, w: 1, h: frac },
    kept,
  }
}

/** CSS object-position that shows the same crop as `framing` with object-fit: cover. */
export function objectPosition(f: Framing): string {
  const pct = (start: number, size: number) => (size >= 0.999 ? 50 : Math.round((start / (1 - size)) * 1000) / 10)
  return `${pct(f.crop.x, f.crop.w)}% ${pct(f.crop.y, f.crop.h)}%`
}

/**
 * Instagram feed posts take anything from 4:5 portrait to 1.91:1 landscape.
 * A post keeps the photo's own shape inside that range.
 */
export function postShape(photo: Pick<Photo, 'width' | 'height'>): { w: number; h: number; aspect: number; label: string } {
  const aspect = Math.max(0.8, Math.min(1.91, photo.width / photo.height))
  const h = Math.round(1080 / aspect)
  const o = orientation(aspect)
  const named: Array<[number, string]> = [[0.8, '4:5'], [1, '1:1'], [4 / 3, '4:3'], [1.5, '3:2'], [16 / 9, '16:9'], [1.91, '1.91:1']]
  const ratio = named.find(([r]) => Math.abs(aspect - r) / r < 0.02)?.[1] ?? `${aspect.toFixed(2)}:1`
  return { w: 1080, h, aspect, label: `${ratio} ${o < 0 ? 'portrait' : o > 0 ? 'landscape' : 'square'}` }
}
