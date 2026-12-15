import { LAST_SHOT_MS, SHOT_MS, reelMs } from './story'
import type { Framing } from './frame'

const INK = '#17131c'
const FONT = "'Bricolage Grotesque', system-ui, sans-serif"
const cache = new Map<string, Promise<HTMLImageElement>>()

export function loadImage(url: string): Promise<HTMLImageElement> {
  let hit = cache.get(url)
  if (!hit) {
    hit = new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Could not load image'))
      img.src = url
    })
    cache.set(url, hit)
  }
  return hit
}

type Drawable = CanvasImageSource & { width: number; height: number }

const softCache = new WeakMap<object, HTMLCanvasElement>()

/** A tiny copy of the image; scaled back up it reads as a heavy blur, in every browser. */
function soft(img: Drawable): HTMLCanvasElement {
  let c = softCache.get(img)
  if (!c) {
    c = document.createElement('canvas')
    const s = 18 / Math.max(img.width, img.height)
    c.width = Math.max(2, Math.round(img.width * s))
    c.height = Math.max(2, Math.round(img.height * s))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    softCache.set(img, c)
  }
  return c
}

/**
 * Draws `img` into the box as `framing` says: its crop filling the box, or the
 * whole photo on a blurred fill of itself. `zoom` above 1 pushes in toward the
 * middle of what is shown, for the reel's slow moves.
 */
export function drawFramed(ctx: CanvasRenderingContext2D, img: Drawable, framing: Framing, x: number, y: number, w: number, h: number, zoom = 1) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  if (framing.mode === 'cover') {
    const c = framing.crop
    const cw = (c.w * img.width) / zoom
    const ch = (c.h * img.height) / zoom
    const cx = (c.x + c.w / 2) * img.width
    const cy = (c.y + c.h / 2) * img.height
    // the crop is chosen for this box's shape; tiny rounding drift is absorbed by cover scaling
    const scale = Math.max(w / cw, h / ch)
    const sw = w / scale
    const sh = h / scale
    ctx.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh, x, y, w, h)
  } else {
    const fill = soft(img)
    const cover = Math.max(w / fill.width, h / fill.height) * 1.1
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(fill, x + (w - fill.width * cover) / 2, y + (h - fill.height * cover) / 2, fill.width * cover, fill.height * cover)
    ctx.fillStyle = 'rgba(23, 19, 28, 0.28)'
    ctx.fillRect(x, y, w, h)
    const s = Math.min(w / img.width, h / img.height) * zoom
    const dw = img.width * s
    const dh = img.height * s
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
  }
  ctx.restore()
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export interface Overlay {
  /** ink band along the bottom, for covers and title frames */
  title?: string
  /** white sticker, bottom left, for place names and question boxes */
  sticker?: string
}

export function drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, o: Overlay) {
  const u = w / 1080
  if (o.title) {
    const bandH = 150 * u
    ctx.fillStyle = INK
    ctx.fillRect(0, h - bandH, w, bandH)
    ctx.fillStyle = '#fff4e6'
    ctx.font = `800 ${64 * u}px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(o.title, w / 2, h - bandH / 2, w - 80 * u)
  }
  if (o.sticker) {
    ctx.font = `800 ${52 * u}px ${FONT}`
    const tw = Math.min(ctx.measureText(o.sticker).width, w - 200 * u)
    const bw = tw + 72 * u
    const bh = 104 * u
    const x = 60 * u
    const y = h - (o.title ? 150 * u : 0) - bh - 150 * u
    roundRect(ctx, x, y, bw, bh, 26 * u)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.lineWidth = 7 * u
    ctx.strokeStyle = INK
    ctx.stroke()
    ctx.fillStyle = INK
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(o.sticker, x + 36 * u, y + bh / 2 + 2 * u, tw)
  }
}

/** One finished image at export size: a story frame, a carousel slide or a post. */
export async function renderStill(url: string, framing: Framing, w: number, h: number, overlay: Overlay = {}): Promise<Blob> {
  const img = await loadImage(url)
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, w, h)
  drawFramed(ctx, img, framing, 0, 0, w, h)
  drawOverlay(ctx, w, h, overlay)
  return toJpeg(canvas)
}

export function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Export failed'))), 'image/jpeg', 0.92))
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** Uses the phone's share sheet when it can take files; otherwise downloads. */
export async function shareOrDownload(files: Array<{ blob: Blob; name: string }>, text?: string): Promise<'shared' | 'downloaded'> {
  const list = files.map((f) => new File([f.blob], f.name, { type: f.blob.type }))
  if (navigator.canShare?.({ files: list })) {
    try {
      await navigator.share({ files: list, text })
      return 'shared'
    } catch {
      /* cancelled or refused: fall back to saving */
    }
  }
  for (const f of files) {
    download(f.blob, f.name)
    await new Promise((r) => setTimeout(r, 250))
  }
  return 'downloaded'
}

const FADE_MS = 320

/** Draws the reel at time `t`: slow push in or out on each shot, a short dissolve between shots. */
export function drawReel(ctx: CanvasRenderingContext2D, imgs: HTMLImageElement[], framings: Framing[], t: number, w: number, h: number, title: string) {
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, w, h)
  if (!imgs.length) return
  const total = reelMs(imgs.length)
  const time = Math.max(0, Math.min(t, total - 1))
  const i = Math.min(imgs.length - 1, Math.floor(time / SHOT_MS))
  const start = i * SHOT_MS
  const length = i === imgs.length - 1 ? LAST_SHOT_MS : SHOT_MS
  const zoomAt = (index: number, at: number, len: number) => {
    const p = Math.max(0, Math.min(1, at / len))
    return index % 2 === 0 ? 1 + 0.08 * p : 1.08 - 0.08 * p
  }
  drawFramed(ctx, imgs[i], framings[i], 0, 0, w, h, zoomAt(i, time - start, length))
  const left = start + length - time
  if (i < imgs.length - 1 && left < FADE_MS) {
    ctx.globalAlpha = 1 - left / FADE_MS
    drawFramed(ctx, imgs[i + 1], framings[i + 1], 0, 0, w, h, zoomAt(i + 1, -left, SHOT_MS))
    ctx.globalAlpha = 1
  }
  if (i === 0 && title) {
    ctx.globalAlpha = Math.max(0, Math.min(1, (SHOT_MS - time) / 400))
    drawOverlay(ctx, w, h, { title })
    ctx.globalAlpha = 1
  }
}

export function reelMime(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null
  const options = [
    { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ]
  return options.find((o) => MediaRecorder.isTypeSupported(o.mime)) ?? null
}

/** Records the reel in real time from a canvas. A 26 second reel takes 26 seconds. */
export async function recordReel(urls: string[], framings: Framing[], title: string, onProgress: (p: number) => void): Promise<{ blob: Blob; ext: string }> {
  const type = reelMime()
  if (!type) throw new Error('This browser cannot record video.')
  const imgs = await Promise.all(urls.map(loadImage))
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 1280
  const ctx = canvas.getContext('2d')!
  const total = reelMs(imgs.length)
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type.mime, videoBitsPerSecond: 6_000_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
  drawReel(ctx, imgs, framings, 0, canvas.width, canvas.height, title)
  recorder.start(250)
  const t0 = performance.now()
  await new Promise<void>((resolve) => {
    // setTimeout, not requestAnimationFrame: the recording must keep going in a background tab
    const tick = () => {
      const t = performance.now() - t0
      drawReel(ctx, imgs, framings, t, canvas.width, canvas.height, title)
      onProgress(Math.min(1, t / total))
      if (t >= total) resolve()
      else setTimeout(tick, 1000 / 30)
    }
    tick()
  })
  recorder.stop()
  await stopped
  return { blob: new Blob(chunks, { type: type.mime.split(';')[0] }), ext: type.ext }
}
