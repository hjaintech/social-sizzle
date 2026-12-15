import type { Timeline } from './reel'
import type { Framing } from './frame'
import type { Clip } from '../types'
import { loadClip, pauseClip, syncClip } from './clip'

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

type Drawable = (CanvasImageSource & { width: number; height: number }) | HTMLVideoElement

/** A video element's width and height attributes are not its picture size. */
function sizeOf(img: Drawable): { width: number; height: number } {
  return img instanceof HTMLVideoElement ? { width: img.videoWidth, height: img.videoHeight } : img
}

const softCache = new WeakMap<object, HTMLCanvasElement>()

/** A tiny copy of the image; scaled back up it reads as a heavy blur, in every browser. A video's is redrawn every frame. */
function soft(img: Drawable): HTMLCanvasElement {
  let c = softCache.get(img)
  const video = img instanceof HTMLVideoElement
  if (!c || video) {
    const { width, height } = sizeOf(img)
    c ??= document.createElement('canvas')
    const s = 18 / Math.max(width, height)
    c.width = Math.max(2, Math.round(width * s))
    c.height = Math.max(2, Math.round(height * s))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    softCache.set(img, c)
  }
  return c
}

/**
 * Draws `img` into the box as `framing` says: its crop filling the box, or the
 * whole photo on a blurred fill of itself. `zoom` above 1 pushes in toward the
 * middle of what is shown, for the reel's slow moves. `pan`, from -1 to 1,
 * slides the view across the room that zoom leaves, for a sideways move.
 */
export function drawFramed(ctx: CanvasRenderingContext2D, source: Drawable, framing: Framing, x: number, y: number, w: number, h: number, zoom = 1, pan = 0) {
  const img = source
  const { width: iw, height: ih } = sizeOf(source)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  if (framing.mode === 'cover') {
    const c = framing.crop
    const cw = (c.w * iw) / zoom
    const ch = (c.h * ih) / zoom
    const cx = (c.x + c.w / 2) * iw + (pan * (c.w * iw - cw)) / 2
    const cy = (c.y + c.h / 2) * ih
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
    const s = Math.min(w / iw, h / ih) * zoom
    const dw = iw * s
    const dh = ih * s
    ctx.drawImage(img, x + (w - dw) / 2 + (pan * Math.max(0, dw - w)) / 2, y + (h - dh) / 2, dw, dh)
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

/** An audio context made and resumed inside a tap, before any await, so every browser lets it play. */
export function unlockAudio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null
  const ac = new AudioContext()
  void ac.resume()
  return ac
}

const FADE_MS = 320

/** One photo of a reel shot, loaded and framed for its box. A clip draws from its video, its poster stands in until a frame is ready. */
export interface ReelPiece {
  img: HTMLImageElement
  framing: Framing
  clip?: { video: HTMLVideoElement; clip: Clip }
}

/**
 * Draws shot `index` at `at` ms into it. A single photo pushes slowly in or out.
 * A split shot stacks two wide photos that drift sideways in opposite directions.
 */
function drawShot(ctx: CanvasRenderingContext2D, shot: ReelPiece[], index: number, at: number, len: number, w: number, h: number, playing: boolean) {
  const p = Math.max(0, Math.min(1, at / len))
  const c = shot[0].clip
  if (shot.length === 1 && c) {
    // a clip moves by itself: no push in
    const ready = syncClip(c.video, c.clip, at, playing)
    drawFramed(ctx, ready ? c.video : shot[0].img, shot[0].framing, 0, 0, w, h)
    return
  }
  if (shot.length === 1) {
    const zoom = index % 2 === 0 ? 1 + 0.08 * p : 1.08 - 0.08 * p
    drawFramed(ctx, shot[0].img, shot[0].framing, 0, 0, w, h, zoom)
    return
  }
  const gap = Math.max(4, Math.round(h * 0.008))
  const top = Math.round((h - gap) / 2)
  ctx.fillStyle = INK
  ctx.fillRect(0, top, w, gap)
  const ease = p * p * (3 - 2 * p) * 0.6 + p * 0.4
  const pan = -1 + 2 * ease
  drawFramed(ctx, shot[0].img, shot[0].framing, 0, 0, w, top, 1.12, pan)
  drawFramed(ctx, shot[1].img, shot[1].framing, 0, top + gap, w, h - top - gap, 1.12, -pan)
}

/** Draws the reel at time `t`: each shot moves slowly, with a short dissolve between shots. */
export function drawReel(ctx: CanvasRenderingContext2D, shots: ReelPiece[][], tl: Timeline, t: number, w: number, h: number, title: string, playing = true) {
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, w, h)
  if (!shots.length) return
  const time = Math.max(0, Math.min(t, tl.total - 1))
  let i = 0
  while (i < shots.length - 1 && time >= tl.starts[i + 1]) i++
  const start = tl.starts[i]
  const length = tl.lengths[i]
  drawShot(ctx, shots[i], i, time - start, length, w, h, playing)
  const left = start + length - time
  // clips not on screen stay still
  shots.forEach((s, k) => k !== i && k !== i + 1 && s[0].clip && pauseClip(s[0].clip.video))
  if (i < shots.length - 1 && left < FADE_MS) {
    ctx.globalAlpha = 1 - left / FADE_MS
    ctx.fillStyle = INK
    ctx.fillRect(0, 0, w, h)
    drawShot(ctx, shots[i + 1], i + 1, -left, tl.lengths[i + 1], w, h, playing)
    ctx.globalAlpha = 1
  }
  if (i === 0 && title) {
    ctx.globalAlpha = Math.max(0, Math.min(1, (length - time) / 400))
    drawOverlay(ctx, w, h, { title })
    ctx.globalAlpha = 1
  }
}

/** Stops every clip of a reel, when its preview or recording ends. */
export function stopClips(shots: ReelPiece[][]) {
  for (const s of shots) for (const p of s) if (p.clip) pauseClip(p.clip.video)
}

/** Loads a reel shot's photos, and the video of a clip shot. */
export function loadPieces(shot: Array<{ url: string; framing: Framing; clip?: Clip }>): Promise<ReelPiece[]> {
  return Promise.all(
    shot.map(async (p) => {
      const img = await loadImage(p.url)
      // a clip this browser will not play falls back to its poster
      const video = p.clip ? await loadClip(p.clip).catch(() => null) : null
      return { img, framing: p.framing, clip: video && p.clip ? { video, clip: p.clip } : undefined }
    }),
  )
}

export function reelMime(withAudio = false): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null
  const options = [
    ...(withAudio
      ? [
          { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
          { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
          { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
        ]
      : []),
    { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ]
  return options.find((o) => MediaRecorder.isTypeSupported(o.mime)) ?? null
}

/**
 * Records the reel in real time from a canvas, with `audio` mixed in when given.
 * A 26 second reel takes 26 seconds. Safari only lets audio start from a
 * tap, so make `audioContext` with unlockAudio() before the first await.
 */
export async function recordReel(
  shots: Array<Array<{ url: string; framing: Framing; clip?: Clip }>>,
  tl: Timeline,
  title: string,
  audio: Promise<AudioBuffer | null>,
  onProgress: (p: number) => void,
  audioContext?: AudioContext | null,
): Promise<{ blob: Blob; ext: string }> {
  const ac = audioContext ?? (typeof AudioContext !== 'undefined' ? new AudioContext() : null)
  try {
    const buffer = await audio
    const type = reelMime(!!buffer)
    if (!type) throw new Error('This browser cannot record video.')
    const pieces = await Promise.all(shots.map(loadPieces))
    await document.fonts?.ready
    const canvas = document.createElement('canvas')
    canvas.width = 720
    canvas.height = 1280
    const ctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(30)
    let source: AudioBufferSourceNode | null = null
    if (buffer && ac) {
      await ac.resume()
      const dest = ac.createMediaStreamDestination()
      source = ac.createBufferSource()
      source.buffer = buffer
      source.connect(dest)
      dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track))
    }
    const recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
    drawReel(ctx, pieces, tl, 0, canvas.width, canvas.height, title)
    recorder.start(250)
    source?.start()
    const t0 = performance.now()
    await new Promise<void>((resolve) => {
      // setTimeout, not requestAnimationFrame: the recording must keep going in a background tab
      const tick = () => {
        const t = performance.now() - t0
        drawReel(ctx, pieces, tl, t, canvas.width, canvas.height, title)
        onProgress(Math.min(1, t / tl.total))
        if (t >= tl.total) resolve()
        else setTimeout(tick, 1000 / 30)
      }
      tick()
    })
    recorder.stop()
    await stopped
    source?.stop()
    stopClips(pieces)
    return { blob: new Blob(chunks, { type: type.mime.split(';')[0] }), ext: type.ext }
  } finally {
    void ac?.close()
  }
}

/**
 * A story frame from a clip: the clip's stretch with the frame's words on top,
 * recorded in real time at story size. Muted; Instagram adds music.
 */
export async function recordStoryClip(posterUrl: string, clip: Clip, framing: Framing, overlay: Overlay, onProgress: (p: number) => void): Promise<{ blob: Blob; ext: string }> {
  const type = reelMime()
  if (!type) throw new Error('This browser cannot record video.')
  const [piece] = await loadPieces([{ url: posterUrl, framing, clip }])
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 1280
  const ctx = canvas.getContext('2d')!
  const total = Math.max(1000, clip.length * 1000)
  const draw = (at: number) => {
    ctx.fillStyle = INK
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const ready = piece.clip ? syncClip(piece.clip.video, clip, at, true) : false
    drawFramed(ctx, ready && piece.clip ? piece.clip.video : piece.img, framing, 0, 0, canvas.width, canvas.height)
    drawOverlay(ctx, canvas.width, canvas.height, overlay)
  }
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type.mime, videoBitsPerSecond: 5_000_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
  draw(0)
  recorder.start(250)
  const t0 = performance.now()
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = performance.now() - t0
      draw(t)
      onProgress(Math.min(1, t / total))
      if (t >= total) resolve()
      else setTimeout(tick, 1000 / 30)
    }
    tick()
  })
  recorder.stop()
  await stopped
  if (piece.clip) pauseClip(piece.clip.video)
  return { blob: new Blob(chunks, { type: type.mime.split(';')[0] }), ext: type.ext }
}
