import type { Features, Saliency } from '../types'
import { ctx2d, makeCanvas, type Canvas } from './canvas'

let scratch: Canvas | null = null

function pixels(src: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  scratch ??= makeCanvas(w, h)
  scratch.width = w
  scratch.height = h
  const ctx = ctx2d(scratch, { willReadFrequently: true })
  ctx.drawImage(src, 0, 0, w, h)
  return ctx.getImageData(0, 0, w, h).data
}

function gray(src: CanvasImageSource, w: number, h: number): Float32Array {
  const px = pixels(src, w, h)
  const out = new Float32Array(w * h)
  for (let i = 0; i < out.length; i++) {
    out[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]
  }
  return out
}

/** Measures one photo. `src` can be any drawable of size `w` by `h`; a small thumbnail is enough. */
export function measure(src: CanvasImageSource, w: number, h: number): Features {
  // difference hash: is each pixel brighter than its right-hand neighbour, on a 9x8 grid
  const g9 = gray(src, 9, 8)
  let hash = 0n
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      hash = (hash << 1n) | (g9[y * 9 + x] > g9[y * 9 + x + 1] ? 1n : 0n)
    }
  }

  // sharpness: variance of a 4-neighbour Laplacian
  const N = 64
  const g = gray(src, N, N)
  let sum = 0
  let sumSq = 0
  let lum = 0
  let count = 0
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x
      const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - N] - g[i + N]
      sum += lap
      sumSq += lap * lap
      count++
    }
  }
  for (let i = 0; i < g.length; i++) lum += g[i]
  const mean = sum / count
  const sharpness = sumSq / count - mean * mean

  // colorfulness (Hasler and Suesstrunk)
  const px = pixels(src, 32, 32)
  let rg = 0
  let yb = 0
  let rg2 = 0
  let yb2 = 0
  const n = 32 * 32
  for (let i = 0; i < n; i++) {
    const r = px[i * 4]
    const gg = px[i * 4 + 1]
    const b = px[i * 4 + 2]
    const a = r - gg
    const c = 0.5 * (r + gg) - b
    rg += a
    yb += c
    rg2 += a * a
    yb2 += c * c
  }
  const mrg = rg / n
  const myb = yb / n
  const spread = Math.sqrt(Math.max(0, rg2 / n - mrg * mrg) + Math.max(0, yb2 / n - myb * myb))
  const colorfulness = Math.min(1, (spread + 0.3 * Math.sqrt(mrg * mrg + myb * myb)) / 110)

  return { hash, sharpness, brightness: lum / g.length / 255, colorfulness, saliency: saliency(src, w, h) }
}

/** Number of differing bits between two hashes: 0 is identical, 64 is opposite. */
export function hamming(a: bigint, b: bigint): number {
  let x = a ^ b
  let n = 0
  while (x) {
    x &= x - 1n
    n++
  }
  return n
}

/** Grid cells along the photo's long edge. */
const SAL_EDGE = 32

function lab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    c /= 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const R = lin(r)
  const G = lin(g)
  const B = lin(b)
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505)
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B)
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/**
 * Where the subject is, without a model: colour that stands out from the
 * whole frame (frequency-tuned saliency), detail and edges, and skin tones,
 * so people near a corner still count. Flat background ends up at 0.
 */
export function saliency(src: CanvasImageSource, w: number, h: number): Saliency {
  const cols = w >= h ? SAL_EDGE : Math.max(4, Math.round((SAL_EDGE * w) / h))
  const rows = h >= w ? SAL_EDGE : Math.max(4, Math.round((SAL_EDGE * h) / w))
  // sample at twice the grid, then pool 2x2
  const W = cols * 2
  const H = rows * 2
  const px = pixels(src, W, H)
  const n = W * H
  const L = new Float32Array(n)
  const A = new Float32Array(n)
  const B = new Float32Array(n)
  const skin = new Float32Array(n)
  let mL = 0
  let mA = 0
  let mB = 0
  for (let i = 0; i < n; i++) {
    const r = px[i * 4]
    const g = px[i * 4 + 1]
    const b = px[i * 4 + 2]
    const [l, a, bb] = lab(r, g, b)
    L[i] = l
    A[i] = a
    B[i] = bb
    mL += l
    mA += a
    mB += bb
    const y = 0.299 * r + 0.587 * g + 0.114 * b
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
    skin[i] = y > 50 && y < 240 && cb > 77 && cb < 127 && cr > 135 && cr < 173 && r > g && r > b ? 1 : 0
  }
  mL /= n
  mA /= n
  mB /= n
  const color = new Float32Array(n)
  const edge = new Float32Array(n)
  let maxC = 1e-6
  let maxE = 1e-6
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      color[i] = Math.hypot(L[i] - mL, A[i] - mA, B[i] - mB)
      const gx = L[y * W + Math.min(W - 1, x + 1)] - L[y * W + Math.max(0, x - 1)]
      const gy = L[Math.min(H - 1, y + 1) * W + x] - L[Math.max(0, y - 1) * W + x]
      edge[i] = Math.hypot(gx, gy)
      if (color[i] > maxC) maxC = color[i]
      if (edge[i] > maxE) maxE = edge[i]
    }
  }
  const data = new Float32Array(cols * rows)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let v = 0
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = (y * 2 + dy) * W + x * 2 + dx
          v += 0.5 * (color[i] / maxC) + 0.3 * (edge[i] / maxE) + 0.6 * skin[i]
        }
      }
      data[y * cols + x] = v / 4
    }
  }
  // what is typical of the frame is background: keep only what rises above it
  const floor = [...data].sort((a, b) => a - b)[Math.floor(data.length * 0.5)]
  let max = 1e-6
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.max(0, data[i] - floor)
    if (data[i] > max) max = data[i]
  }
  for (let i = 0; i < data.length; i++) data[i] /= max
  return { cols, rows, data }
}
