import type { GeoPoint, Photo, Turn, TurnBy } from '../types'
import { release } from './canvas'
import { isHeif, readExif, type ExifInfo } from './exif'
import { checkEyes, warmFaces } from './eyes'
import { embed, warmEmbedder } from './similar'
import { heicToJpeg } from './heic'
import { canDrawOffscreen, firstTurn, prepare, type Prepared } from './prepare'
import type { PhotoJob, PhotoReply } from './photo.worker'
import { ClipError, clipFromFile, isVideo } from './video'
import { isStraight, orientationHonored, STRAIGHT, type Decoded } from './upright'

export const MAX_PHOTOS = 300
/** Clips are read one at a time and each takes a few seconds, so fewer are taken. */
export const MAX_CLIPS = 30

let nextId = 1

export interface KnownMeta {
  takenAt?: number
  geo?: GeoPoint
}

async function decode(blob: Blob): Promise<Decoded> {
  if ('createImageBitmap' in window) {
    try {
      const bmp = await createImageBitmap(blob)
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() }
    } catch {
      /* fall through to <img>, which decodes a few formats the bitmap API does not */
    }
  }
  const url = URL.createObjectURL(blob)
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
  return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
}

/**
 * Decodes with the browser first. Only Safari reads HEIC itself, so when that
 * fails on a HEIC file it is converted on-device to a JPEG, and the JPEG is
 * what the later screens draw from.
 */
async function decodeAny(blob: Blob) {
  try {
    return { img: await decode(blob), source: blob }
  } catch (err) {
    if (!(await isHeif(blob))) throw err
    const source = await heicToJpeg(blob)
    return { img: await decode(source), source }
  }
}

/** Turns one image blob into a Photo on the page: thumbnail, measurements, time and place, turned upright. */
export async function photoFromBlob(blob: Blob, name: string, fileTime: number, known?: KnownMeta): Promise<Photo> {
  const [exif, { img, source }] = await Promise.all([known ? Promise.resolve<ExifInfo>(known) : readExif(blob), decodeAny(blob)])
  let prepared: Prepared
  try {
    // HEIC carries its turn in the container, which the decoder applies; its EXIF tag is not used
    const tag = source === blob ? (exif.orientation ?? 1) : 1
    const byHand = tag !== 1 && !(await orientationHonored(decode)) ? tag : 1
    const { turn, by } = firstTurn(img, byHand)
    prepared = await prepare(img, turn, by)
  } finally {
    img.close()
  }
  return finish(prepared, metaOf(name, fileTime, exif), URL.createObjectURL(source))
}

type Meta = Pick<Photo, 'id' | 'name' | 'takenAt' | 'hasCaptureTime' | 'geo'>

function metaOf(name: string, fileTime: number, exif: ExifInfo): Meta {
  return { id: 'p' + nextId++, name, takenAt: exif.takenAt ?? fileTime, hasCaptureTime: exif.takenAt !== undefined, geo: exif.geo }
}

/**
 * The last step of reading a photo, always on the page: the two on-device
 * models (picture fingerprint, closed eyes), then the Photo itself.
 * `source` is the object URL of the file as imported.
 */
async function finish(p: Prepared, meta: Meta, source: string): Promise<Photo> {
  const f = { ...p.f }
  try {
    f.look = await embed(p.look)
    if (p.eyesView) f.eyes = await checkEyes(p.eyesView)
  } finally {
    for (const c of [p.look, p.eyesView]) {
      if (c && 'close' in c) c.close()
      else if (c) release(c)
    }
  }
  const straight = isStraight(p.turn)
  return {
    ...meta,
    url: p.turned ? URL.createObjectURL(p.turned) : source,
    thumb: p.thumb,
    width: p.width,
    height: p.height,
    f,
    // a user's choice is kept even when it is "as shot", so no later check overrides it
    upright: straight && p.by !== 'you' ? undefined : { turn: p.turn, by: p.by, original: source },
  }
}

/**
 * The same photo turned a new way, redrawn from the file as imported so turns
 * never stack up blur. Keeps the photo's id, time and place.
 */
export async function turnPhoto(photo: Photo, turn: Turn, by: TurnBy): Promise<Photo> {
  const original = photo.upright?.original ?? photo.url
  const blob = await (await fetch(original)).blob()
  const img = await decode(blob)
  let prepared: Prepared
  try {
    prepared = await prepare(img, { ...turn, quarter: ((turn.quarter % 4) + 4) % 4 }, by)
  } finally {
    img.close()
  }
  const next = await finish(prepared, photo, original)
  if (photo.url !== original && photo.url !== next.url) URL.revokeObjectURL(photo.url)
  return next
}

/** The turn a photo is shown with now. */
export function turnOf(photo: Photo): Turn {
  return photo.upright?.turn ?? STRAIGHT
}

export interface IngestResult {
  photos: Photo[]
  /** clips this browser could not play, or too short to use */
  skippedVideos: number
  /** of those, the ones under a second */
  shortVideos: number
  /** files left out: unreadable images, anything past the cap */
  skippedOther: number
}

/**
 * Gets the slow one-off work started before any photo is picked: the two
 * on-device models (one after the other, since they share a runtime that
 * would otherwise download twice) and the import workers.
 */
export function warmUp(): void {
  void warmEmbedder().then(warmFaces)
  pool()
}

// ---- import workers -------------------------------------------------------

interface Slot {
  run(file: Blob, known?: KnownMeta): Promise<{ exif: ExifInfo; prepared: Prepared } | null>
}

let slots: Slot[] | null | undefined

/** Phones short on memory or cores read two photos at a time, others three: each full photo is tens of MB decoded. */
function poolSize(): number {
  const nav = navigator as Navigator & { deviceMemory?: number }
  const lean = (nav.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4
  return lean ? 2 : 3
}

/** The import workers, or null where this browser cannot run them (then photos are read on the page). */
function pool(): Slot[] | null {
  if (slots !== undefined) return slots
  if (typeof Worker === 'undefined' || !canDrawOffscreen()) return (slots = null)
  try {
    slots = Array.from({ length: poolSize() }, makeSlot)
  } catch {
    slots = null
  }
  return slots
}

function makeSlot(): Slot {
  let worker: Worker | null = new Worker(new URL('./photo.worker.ts', import.meta.url), { type: 'module' })
  let jobs = 0
  const waiting = new Map<number, (r: PhotoReply | null) => void>()
  worker.onmessage = (e: MessageEvent<PhotoReply>) => {
    waiting.get(e.data.job)?.(e.data)
    waiting.delete(e.data.job)
  }
  // a worker that cannot start or crashes hands its photos back to the page
  worker.onerror = () => {
    worker?.terminate()
    worker = null
    waiting.forEach((done) => done(null))
    waiting.clear()
  }
  return {
    run(file, known) {
      if (!worker) return Promise.resolve(null)
      const job = ++jobs
      return new Promise((resolve) => {
        waiting.set(job, (r) => resolve(r?.ok ? { exif: r.exif, prepared: r.prepared } : null))
        worker!.postMessage({ job, file, known } satisfies PhotoJob)
      })
    },
  }
}

/** One image file to a Photo: read in a worker where it can be, else on the page. */
async function readOne(slot: Slot | undefined, file: File): Promise<() => Promise<Photo>> {
  const got = slot ? await slot.run(file) : null
  if (got) {
    return () => finish(got.prepared, metaOf(file.name, file.lastModified, got.exif), URL.createObjectURL(file))
  }
  const photo = await photoFromBlob(file, file.name, file.lastModified)
  return async () => photo
}

export async function ingestFiles(files: File[], onProgress: (done: number, total: number) => void, onPhoto?: (p: Photo) => void): Promise<IngestResult> {
  warmUp()
  const images = files.filter((f) => !isVideo(f) && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name)))
  const videos = files.filter(isVideo)
  const list = images.slice(0, MAX_PHOTOS)
  const clips = videos.slice(0, MAX_CLIPS)
  let skippedVideos = 0
  let shortVideos = 0
  let skippedOther = files.length - images.length - videos.length + (images.length - list.length) + (videos.length - clips.length)
  const photos: Photo[] = []
  let done = 0
  let cursor = 0
  const total = list.length + clips.length
  onProgress(0, total)
  const add = (p: Photo) => {
    photos.push(p)
    onPhoto?.(p)
  }
  // Each lane reads one photo while the models finish the one before it, so
  // the workers and the page's thread stay busy together. Lanes without a
  // worker read on the page, a few at a time to keep memory flat on phones.
  const workers = pool()
  const lane = async (slot: Slot | undefined) => {
    let models: Promise<void> = Promise.resolve()
    while (cursor < list.length) {
      const file = list[cursor++]
      let last: () => Promise<Photo>
      try {
        last = await readOne(slot, file)
      } catch {
        skippedOther++
        onProgress(++done, total)
        continue
      }
      await models
      models = last().then(add, () => void skippedOther++).then(() => onProgress(++done, total))
    }
    await models
  }
  // clips one at a time, alongside the photos: each holds a video decoder
  const clipLane = async () => {
    for (const file of clips) {
      try {
        add(await clipFromFile(file, 'p' + nextId++))
      } catch (e) {
        skippedVideos++
        if (e instanceof ClipError && e.reason === 'short') shortVideos++
        else console.warn('Video left out:', file.name, file.type, e)
      }
      onProgress(++done, total)
    }
  }
  const lanes = workers ?? Array.from({ length: poolSize() - (clips.length ? 1 : 0) }, () => undefined)
  await Promise.all([clipLane(), ...lanes.map(lane)])
  photos.sort((a, b) => a.takenAt - b.takenAt)
  return { photos, skippedVideos, shortVideos, skippedOther }
}
