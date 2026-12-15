import type { Features } from '../types'

let scratch: HTMLCanvasElement | null = null

function pixels(src: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  scratch ??= document.createElement('canvas')
  scratch.width = w
  scratch.height = h
  const ctx = scratch.getContext('2d', { willReadFrequently: true })!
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

/** Measures one photo. `src` can be any drawable; a small thumbnail is enough. */
export function measure(src: CanvasImageSource): Features {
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

  return { hash, sharpness, brightness: lum / g.length / 255, colorfulness }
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
