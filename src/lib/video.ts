import type { Clip, GeoPoint, Photo } from '../types'
import { measure } from './analyze'

/**
 * Video clips from the dump, read on-device. A clip becomes a Photo whose
 * `url` and `thumb` are one still frame (the poster), so every still format
 * works as before, plus a `clip` with the short segment the reel plays.
 */

/** How much of one clip a reel keeps: 10 s, or the whole clip when shorter (Harshit, 2026-12-15). On the 500 ms beat. */
export const CLIP_MAX_MS = 10_000
/** Shorter than this, a clip is not worth a shot of its own. */
const CLIP_MIN_MS = 1000
/** Frames looked at per clip, to choose the stretch and the poster. */
const SAMPLES = 36
const SAMPLE_EDGE = 96
const THUMB_EDGE = 360
const POSTER_EDGE = 1920

export const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(f.name)

function waitFor(el: HTMLMediaElement, ok: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error('timed out')), ms)
    const onOk = () => done()
    const onErr = () => done(new Error('cannot play'))
    function done(err?: Error) {
      clearTimeout(timer)
      el.removeEventListener(ok, onOk)
      el.removeEventListener('error', onErr)
      if (err) reject(err)
      else resolve()
    }
    el.addEventListener(ok, onOk)
    el.addEventListener('error', onErr)
  })
}

/** Why a video was left out, for the message on the first screen. */
export class ClipError extends Error {
  constructor(readonly reason: 'short' | 'unplayable') {
    super(reason)
  }
}

/** Seeks and waits for the frame. A slow seek (a long 4K clip on a phone) is waited out, not fatal. */
async function seek(v: HTMLVideoElement, t: number, ms = 8000) {
  if (Math.abs(v.currentTime - t) < 0.01 && v.readyState >= 2 && !v.seeking) return
  const seeked = waitFor(v, 'seeked', ms).catch((e: Error) => {
    if (e.message !== 'timed out') throw e
  })
  v.currentTime = t
  await seeked
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * A muted, inline video element, loaded far enough to draw frames from.
 * iPhone Safari ignores preload and loads no picture until the video is
 * played or seeked, so after the header it is nudged: a muted play and pause,
 * then a seek, and only then is it judged unplayable.
 */
export async function openVideo(src: string): Promise<HTMLVideoElement> {
  const v = document.createElement('video')
  v.muted = true
  v.defaultMuted = true
  v.playsInline = true
  v.setAttribute('playsinline', '')
  v.setAttribute('muted', '')
  v.preload = 'auto'
  const meta = waitFor(v, 'loadedmetadata', 20000)
  v.src = src
  v.load()
  try {
    await meta
  } catch {
    throw new ClipError('unplayable')
  }
  if (v.readyState < 2) {
    const data = waitFor(v, 'loadeddata', 8000).catch(() => {})
    // low power mode refuses play(); the seek below still loads a frame
    await Promise.race([v.play().then(() => v.pause(), () => {}), sleep(3000)])
    if (v.readyState < 2) await seek(v, Math.min(0.1, (v.duration || 1) / 2)).catch(() => {})
    if (v.readyState < 2) await Promise.race([data, sleep(4000)])
  }
  if (v.readyState < 2 || !v.videoWidth) throw new ClipError('unplayable')
  if (!v.paused) v.pause()
  return v
}

// ---- metadata: capture time and place from the MP4 / QuickTime header ----

const MAC_EPOCH = Date.UTC(1904, 0, 1)

async function bytes(blob: Blob, start: number, length: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, start + length).arrayBuffer())
}

/** Finds the `moov` box at the top level (phones put it first or last) and returns its bytes. */
async function readMoov(blob: Blob): Promise<Uint8Array | null> {
  let pos = 0
  for (let guard = 0; guard < 64 && pos + 8 <= blob.size; guard++) {
    const h = await bytes(blob, pos, 16)
    const dv = new DataView(h.buffer, h.byteOffset, h.byteLength)
    let size = dv.getUint32(0)
    const type = String.fromCharCode(h[4], h[5], h[6], h[7])
    let header = 8
    if (size === 1 && h.length >= 16) {
      size = Number(dv.getBigUint64(8))
      header = 16
    } else if (size === 0) size = blob.size - pos
    if (size < header) return null
    if (type === 'moov') return size > 32 * 1024 * 1024 ? null : bytes(blob, pos, size)
    pos += size
  }
  return null
}

function latin1(buf: Uint8Array): string {
  let s = ''
  for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192))
  return s
}

/**
 * Capture time and place of a video. Apple writes the local time with its
 * offset and an ISO 6709 location; Android writes the location in `©xyz`.
 * The movie header's creation time (UTC) is the fallback.
 */
export async function readVideoMeta(blob: Blob): Promise<{ takenAt?: number; geo?: GeoPoint }> {
  const moov = await readMoov(blob).catch(() => null)
  if (!moov) return {}
  const text = latin1(moov)
  const out: { takenAt?: number; geo?: GeoPoint } = {}

  // the same wall-clock convention as photo EXIF: local time read as local
  const apple = /(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(text.slice(text.indexOf('com.apple.quicktime.creationdate')))
  if (text.includes('com.apple.quicktime.creationdate') && apple) {
    const t = new Date(+apple[1], +apple[2] - 1, +apple[3], +apple[4], +apple[5], +apple[6]).getTime()
    if (Number.isFinite(t) && +apple[1] > 1990) out.takenAt = t
  }
  if (out.takenAt === undefined) {
    const i = text.indexOf('mvhd')
    if (i >= 4 && i + 20 <= moov.length) {
      const dv = new DataView(moov.buffer, moov.byteOffset, moov.byteLength)
      const secs = moov[i + 4] === 1 ? Number(dv.getBigUint64(i + 8)) : dv.getUint32(i + 8)
      const t = MAC_EPOCH + secs * 1000
      if (new Date(t).getUTCFullYear() > 1990 && t < Date.now() + 864e5) out.takenAt = t
    }
  }

  const iso = /([+-]\d{1,2}\.\d+)([+-]\d{1,3}\.\d+)(?:[+-]\d+(?:\.\d+)?)?\//.exec(text)
  if (iso) {
    const lat = parseFloat(iso[1])
    const lon = parseFloat(iso[2])
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) out.geo = { lat, lon }
  }
  return out
}

// ---- choosing the stretch and the poster ----

interface Sample {
  t: number
  score: number
  sharpness: number
  /** mean change from the previous sample, 0 to 1 */
  change: number
}

function grayOf(ctx: CanvasRenderingContext2D, w: number, h: number): Float32Array {
  const px = ctx.getImageData(0, 0, w, h).data
  const g = new Float32Array(w * h)
  for (let i = 0; i < g.length; i++) g[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255
  return g
}

/**
 * Looks at frames across the clip and picks the steadiest, crispest stretch
 * of up to CLIP_MAX_MS. Whip pans and fumbling at the start or end score low.
 */
async function pickStretch(v: HTMLVideoElement, duration: number): Promise<{ start: number; length: number; poster: number }> {
  const lengthMs = Math.min(CLIP_MAX_MS, Math.floor((duration * 1000) / 500) * 500)
  const length = lengthMs / 1000
  const step = Math.max(0.2, duration / SAMPLES)
  const scale = SAMPLE_EDGE / Math.max(v.videoWidth, v.videoHeight)
  const w = Math.max(8, Math.round(v.videoWidth * scale))
  const h = Math.max(8, Math.round(v.videoHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const samples: Sample[] = []
  let prev: Float32Array | null = null
  for (let t = Math.min(0.1, duration / 2); t < duration - 0.05; t += step) {
    await seek(v, t)
    ctx.drawImage(v, 0, 0, w, h)
    const f = measure(canvas, w, h)
    const g = grayOf(ctx, w, h)
    let change = 0
    if (prev) {
      for (let i = 0; i < g.length; i++) change += Math.abs(g[i] - prev[i])
      change /= g.length
    }
    prev = g
    const exposure = 1 - Math.min(1, Math.abs(f.brightness - 0.5) * 2)
    samples.push({ t, score: 0.25 * f.colorfulness + 0.15 * exposure, sharpness: f.sharpness, change })
  }
  if (!samples.length) return { start: 0, length, poster: Math.min(duration / 2, 0.5) }
  const sharpRef = Math.max(...samples.map((s) => s.sharpness)) || 1
  for (const s of samples) {
    // a big jump between frames a fraction of a second apart is a whip pan or a shake
    const shake = Math.max(0, (s.change / step) * 0.2 - 0.08)
    s.score += 0.6 * (s.sharpness / sharpRef) - Math.min(0.6, shake)
  }
  let best = 0
  let bestScore = -Infinity
  for (let start = 0; start <= duration - length + 1e-6; start += step) {
    const inside = samples.filter((s) => s.t >= start && s.t <= start + length)
    if (!inside.length) continue
    let score = inside.reduce((a, s) => a + s.score, 0) / inside.length
    // the first moments of a clip are often the phone still settling
    if (start < 0.4 && duration > length + 1) score -= 0.05
    if (score > bestScore) {
      bestScore = score
      best = start
    }
  }
  const inside = samples.filter((s) => s.t >= best && s.t <= best + length)
  const poster = (inside.length ? inside : samples).reduce((a, s) => (s.sharpness > a.sharpness ? s : a)).t
  return { start: Math.round(best * 100) / 100, length, poster }
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('poster failed'))), 'image/jpeg', 0.9))
}

/**
 * Turns one video file into a Photo with a clip: the best short stretch, a
 * poster frame from inside it, and the clip's own time and place.
 * Throws when this browser cannot play the file.
 */
export async function clipFromFile(file: File, id: string): Promise<Photo> {
  const src = URL.createObjectURL(file)
  let keep = false
  try {
    const [meta, v] = await Promise.all([readVideoMeta(file), openVideo(src)])
    const duration = v.duration
    if (Number.isFinite(duration) && duration * 1000 < CLIP_MIN_MS) throw new ClipError('short')
    if (!Number.isFinite(duration) || !v.videoWidth) throw new ClipError('unplayable')
    // if looking through the clip fails part way, its opening stretch still works
    const pick = await pickStretch(v, duration).catch(() => ({ start: 0, length: Math.min(CLIP_MAX_MS, Math.floor((duration * 1000) / 500) * 500) / 1000, poster: Math.min(0.5, duration / 2) }))
    await seek(v, pick.poster)

    const ps = Math.min(1, POSTER_EDGE / Math.max(v.videoWidth, v.videoHeight))
    const poster = document.createElement('canvas')
    poster.width = Math.round(v.videoWidth * ps)
    poster.height = Math.round(v.videoHeight * ps)
    poster.getContext('2d')!.drawImage(v, 0, 0, poster.width, poster.height)
    const ts = Math.min(1, THUMB_EDGE / Math.max(poster.width, poster.height))
    const thumb = document.createElement('canvas')
    thumb.width = Math.max(1, Math.round(poster.width * ts))
    thumb.height = Math.max(1, Math.round(poster.height * ts))
    thumb.getContext('2d')!.drawImage(poster, 0, 0, thumb.width, thumb.height)
    const posterBlob = await toBlob(poster)
    v.removeAttribute('src')
    v.load()

    const clip: Clip = { src, duration, start: pick.start, length: pick.length }
    keep = true
    return {
      id,
      name: file.name,
      url: URL.createObjectURL(posterBlob),
      thumb: thumb.toDataURL('image/jpeg', 0.72),
      width: poster.width,
      height: poster.height,
      takenAt: meta.takenAt ?? file.lastModified,
      hasCaptureTime: meta.takenAt !== undefined,
      geo: meta.geo,
      f: measure(thumb, thumb.width, thumb.height),
      clip,
    }
  } finally {
    if (!keep) URL.revokeObjectURL(src)
  }
}
