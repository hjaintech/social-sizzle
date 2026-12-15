import type { Turn } from '../types'

/**
 * Turning photos so they sit upright, all on-device.
 *
 * Two things can leave a photo crooked. The camera may store it sideways and
 * say so in an EXIF orientation tag, which nearly every current browser
 * applies by itself (this file checks once, and applies it by hand where the
 * browser does not). And the shot itself may be tilted: a horizon, a table
 * edge or a plate's rim a few degrees off level. That is found here from the
 * photo's long straight lines. Which way is up for a sideways shot with no tag
 * (an overhead plate, say) is not guessed here; that is the opt-in AI check
 * in src/ai/upright.ts, or the user's own turn.
 */

export const STRAIGHT: Turn = { exif: 1, quarter: 0, tilt: 0 }

export function isStraight(t: Turn): boolean {
  return t.exif === 1 && t.quarter % 4 === 0 && t.tilt === 0
}

export interface Decoded {
  src: CanvasImageSource
  w: number
  h: number
  close: () => void
}

/** A tiny JPEG, 2 wide by 1 tall, tagged "rotate 90 clockwise to view" (orientation 6). */
async function taggedJpeg(): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = 2
  c.height = 1
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 2, 1)
  const plain = await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no jpeg'))), 'image/jpeg', 0.9))
  const bytes = new Uint8Array(await plain.arrayBuffer())
  // APP1 "Exif", big-endian TIFF, one IFD entry: 0x0112 SHORT 1 = 6
  const app1 = new Uint8Array([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ])
  return new Blob([bytes.slice(0, 2), app1, bytes.slice(2)], { type: 'image/jpeg' })
}

let honored: Promise<boolean> | null = null

/** Whether `decode` already applies EXIF orientation. Checked once per page. */
export function orientationHonored(decode: (b: Blob) => Promise<Decoded>): Promise<boolean> {
  honored ??= taggedJpeg()
    .then(decode)
    .then((d) => {
      d.close()
      return d.h > d.w
    })
    // if the check itself fails, trust the browser: every current one applies the tag
    .catch(() => true)
  return honored
}

/** How much a photo must be zoomed after a tilt of `deg` so no blank corner shows. */
export function tiltZoom(w: number, h: number, deg: number): number {
  const a = (Math.abs(deg) * Math.PI) / 180
  return Math.cos(a) + Math.sin(a) * Math.max(w / h, h / w)
}

/** Size of the photo once turned. A tilt keeps the size; it zooms in instead. */
export function turnedSize(w: number, h: number, t: Turn): { w: number; h: number } {
  const swap = (t.exif >= 5 && t.exif <= 8 ? 1 : 0) ^ (t.quarter % 2)
  return swap ? { w: h, h: w } : { w, h }
}

/**
 * Draws `src` (as decoded, `w` by `h`) turned by `t` onto a new canvas whose
 * long edge is at most `maxEdge`.
 */
export function drawTurned(src: CanvasImageSource, w: number, h: number, t: Turn, maxEdge: number): HTMLCanvasElement {
  const side = t.exif >= 5 && t.exif <= 8
  const w1 = side ? h : w
  const h1 = side ? w : h
  const size = turnedSize(w, h, t)
  const k = Math.min(1, maxEdge / Math.max(size.w, size.h))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(size.w * k))
  out.height = Math.max(1, Math.round(size.h * k))
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(out.width / 2, out.height / 2)
  ctx.scale(k, k)
  if (t.tilt) {
    ctx.rotate((t.tilt * Math.PI) / 180)
    const z = tiltZoom(size.w, size.h, t.tilt)
    ctx.scale(z, z)
  }
  ctx.rotate(((t.quarter % 4) * Math.PI) / 2)
  ctx.translate(-w1 / 2, -h1 / 2)
  // the EXIF orientation transforms, mapping the stored w x h into the upright w1 x h1 box
  switch (t.exif) {
    case 2: ctx.transform(-1, 0, 0, 1, w, 0); break
    case 3: ctx.transform(-1, 0, 0, -1, w, h); break
    case 4: ctx.transform(1, 0, 0, -1, 0, h); break
    case 5: ctx.transform(0, 1, 1, 0, 0, 0); break
    case 6: ctx.transform(0, 1, -1, 0, h, 0); break
    case 7: ctx.transform(0, -1, -1, 0, h, w); break
    case 8: ctx.transform(0, -1, 1, 0, 0, w); break
  }
  ctx.drawImage(src, 0, 0, w, h)
  return out
}

/** Largest tilt looked for, in degrees. Beyond this a slant is a choice, not a slip. */
const MAX_TILT = 10
const STEP = 0.25
/** Most zoom a straightening may cost; past it the photo is left as shot. */
const MAX_ZOOM = 1.22

export interface TiltReading {
  /** degrees clockwise the photo is tilted; the fix is the opposite */
  deg: number
  /** how much sharper the lines line up at `deg` than at level, 1 means no better */
  gain: number
  /** the longest line found, as a share of the frame it runs across */
  line: number
}

/**
 * Finds how far a photo is tilted from its long straight lines: horizons,
 * table and counter edges, door frames, a tray's rim. Edges are projected
 * across the frame at each small angle; at the true tilt they stack into a
 * few tall bins. A round plate on its own adds nothing either way, so it
 * neither causes nor blocks a fix. `c` is a small upright copy of the photo.
 */
export function readTilt(c: HTMLCanvasElement): TiltReading {
  const W = c.width
  const H = c.height
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data
  const g = new Float32Array(W * H)
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]

  // Sobel, then keep strong edges that run near level (hx, hy) or near upright (vx, vy)
  const mags: number[] = []
  const cand: Array<[number, number, number, number, number]> = []
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      const gx = g[i - W + 1] + 2 * g[i + 1] + g[i + W + 1] - g[i - W - 1] - 2 * g[i - 1] - g[i + W - 1]
      const gy = g[i + W - 1] + 2 * g[i + W] + g[i + W + 1] - g[i - W - 1] - 2 * g[i - W] - g[i - W + 1]
      const m = Math.hypot(gx, gy)
      if (m < 60) continue
      mags.push(m)
      cand.push([x, y, gx, gy, m])
    }
  }
  const none: TiltReading = { deg: 0, gain: 1, line: 0 }
  if (cand.length < 40) return none
  mags.sort((a, b) => a - b)
  const floor = mags[Math.floor(mags.length * 0.25)]
  const hx: number[] = []
  const hy: number[] = []
  const vx: number[] = []
  const vy: number[] = []
  // within about 14 degrees of level or upright
  for (const [x, y, gx, gy, m] of cand) {
    if (m < floor) continue
    if (Math.abs(gy) > 4 * Math.abs(gx)) {
      hx.push(x - W / 2)
      hy.push(y - H / 2)
    } else if (Math.abs(gx) > 4 * Math.abs(gy)) {
      vx.push(x - W / 2)
      vy.push(y - H / 2)
    }
  }
  const half = Math.ceil(Math.hypot(W, H) / 2) + 2
  const bins = new Int32Array(half * 2 + 1)
  /** sum of squared bin counts, and the tallest bin */
  const stack = (xs: number[], ys: number[], cos: number, sin: number, level: boolean): [number, number] => {
    bins.fill(0)
    for (let i = 0; i < xs.length; i++) {
      // level lines: distance along the normal (-sin, cos); upright lines: along (cos, sin)
      const r = level ? -xs[i] * sin + ys[i] * cos : xs[i] * cos + ys[i] * sin
      bins[Math.round(r) + half]++
    }
    let sq = 0
    let top = 0
    for (let i = 0; i < bins.length; i++) {
      sq += bins[i] * bins[i]
      if (bins[i] > top) top = bins[i]
    }
    return [sq, top]
  }
  const score = (deg: number) => {
    const a = (deg * Math.PI) / 180
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    const [hs, ht] = stack(hx, hy, cos, sin, true)
    const [vs, vt] = stack(vx, vy, cos, sin, false)
    return { s: hs + vs, line: Math.max(ht / W, vt / H) }
  }
  const level = score(0)
  let best = { deg: 0, ...level }
  for (let d = -MAX_TILT; d <= MAX_TILT + 1e-9; d += STEP) {
    if (Math.abs(d) < 1e-9) continue
    const s = score(d)
    if (s.s > best.s) best = { deg: d, ...s }
  }
  return { deg: best.deg, gain: level.s > 0 ? best.s / level.s : 1, line: best.line }
}

/**
 * The tilt fix for a photo, in degrees clockwise, or 0 to leave it. Only a
 * clear, long line that lines up much better off level counts, and only when
 * the zoom it costs stays small.
 */
export function tiltFix(c: HTMLCanvasElement): number {
  const r = readTilt(c)
  if (Math.abs(r.deg) < 0.75 || Math.abs(r.deg) > MAX_TILT - 0.5) return 0
  if (r.gain < 1.6 || r.line < 0.3) return 0
  if (tiltZoom(c.width, c.height, r.deg) > MAX_ZOOM) return 0
  return -r.deg
}
