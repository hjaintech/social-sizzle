import { LAST_SHOT_MS, SHOT_MS, reelMs } from './story'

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

/** Fills the box with the image, cropping the overflow evenly (CSS object-fit: cover). */
export function drawCover(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number, zoom = 1) {
  const scale = Math.max(w / img.width, h / img.height) * zoom
  const dw = img.width * scale
  const dh = img.height * scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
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

function drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, o: Overlay) {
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
export async function renderStill(url: string, w: number, h: number, overlay: Overlay = {}): Promise<Blob> {
  const img = await loadImage(url)
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, w, h)
  drawCover(ctx, img, 0, 0, w, h)
  drawOverlay(ctx, w, h, overlay)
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
export function drawReel(ctx: CanvasRenderingContext2D, imgs: HTMLImageElement[], t: number, w: number, h: number, title: string) {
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
  drawCover(ctx, imgs[i], 0, 0, w, h, zoomAt(i, time - start, length))
  const left = start + length - time
  if (i < imgs.length - 1 && left < FADE_MS) {
    ctx.globalAlpha = 1 - left / FADE_MS
    drawCover(ctx, imgs[i + 1], 0, 0, w, h, zoomAt(i + 1, -left, SHOT_MS))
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
export async function recordReel(urls: string[], title: string, onProgress: (p: number) => void): Promise<{ blob: Blob; ext: string }> {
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
  drawReel(ctx, imgs, 0, canvas.width, canvas.height, title)
  recorder.start(250)
  const t0 = performance.now()
  await new Promise<void>((resolve) => {
    // setTimeout, not requestAnimationFrame: the recording must keep going in a background tab
    const tick = () => {
      const t = performance.now() - t0
      drawReel(ctx, imgs, t, canvas.width, canvas.height, title)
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
