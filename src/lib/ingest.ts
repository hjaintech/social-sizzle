import type { GeoPoint, Photo, Turn, TurnBy } from '../types'
import { measure } from './analyze'
import { isHeif, readExif, type ExifInfo } from './exif'
import { checkEyes, EYES_EDGE, SKIN_MIN, skinShare } from './eyes'
import { embed } from './similar'
import { heicToJpeg } from './heic'
import { clipFromFile, isVideo } from './video'
import { drawTurned, isStraight, orientationHonored, STRAIGHT, tiltFix, turnedSize, type Decoded } from './upright'

export const MAX_PHOTOS = 300
/** Clips are read one at a time and each takes a few seconds, so fewer are taken. */
export const MAX_CLIPS = 30
const THUMB_EDGE = 360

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

/** Turns one image blob into a Photo: thumbnail, measurements, time and place, turned upright. */
export async function photoFromBlob(blob: Blob, name: string, fileTime: number, known?: KnownMeta): Promise<Photo> {
  const [exif, { img, source }] = await Promise.all([known ? Promise.resolve<ExifInfo>(known) : readExif(blob), decodeAny(blob)])
  try {
    // HEIC carries its turn in the container, which the decoder applies; its EXIF tag is not used
    const tag = source === blob ? (exif.orientation ?? 1) : 1
    const byHand = tag !== 1 && !(await orientationHonored(decode)) ? tag : 1
    let turn: Turn = { ...STRAIGHT, exif: byHand }
    const tilt = tiltFix(drawTurned(img.src, img.w, img.h, turn, THUMB_EDGE))
    if (tilt) turn = { ...turn, tilt }
    const meta = {
      id: 'p' + nextId++,
      name,
      takenAt: exif.takenAt ?? fileTime,
      hasCaptureTime: exif.takenAt !== undefined,
      geo: exif.geo,
    }
    return await build(source, img, turn, tilt ? 'photo' : 'camera', meta)
  } finally {
    img.close()
  }
}

type Meta = Pick<Photo, 'id' | 'name' | 'takenAt' | 'hasCaptureTime' | 'geo'>

/** Long edge of a turned copy. Instagram never shows more than 1080 across. */
const TURNED_EDGE = 4096

async function build(blob: Blob, img: Decoded, turn: Turn, by: TurnBy, meta: Meta, original?: string): Promise<Photo> {
  const thumb = drawTurned(img.src, img.w, img.h, turn, THUMB_EDGE)
  const size = turnedSize(img.w, img.h, turn)
  const straight = isStraight(turn)
  const source = original ?? URL.createObjectURL(blob)
  let url = source
  if (!straight) {
    // the turned copy is what every screen and export draws, so they all agree
    const full = drawTurned(img.src, img.w, img.h, turn, TURNED_EDGE)
    url = URL.createObjectURL(await new Promise<Blob>((resolve, reject) => full.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not turn photo'))), 'image/jpeg', 0.92)))
    full.width = full.height = 0
  }
  const f = measure(thumb, thumb.width, thumb.height)
  f.look = await embed(thumb)
  // closed eyes: the face model needs more pixels than the thumbnail, and runs only for photos with people in them
  const px = thumb.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, thumb.width, thumb.height).data
  if (skinShare(px) >= SKIN_MIN) {
    const view = drawTurned(img.src, img.w, img.h, turn, EYES_EDGE)
    f.eyes = await checkEyes(view)
    view.width = view.height = 0
  }
  return {
    ...meta,
    url,
    thumb: thumb.toDataURL('image/jpeg', 0.72),
    width: size.w,
    height: size.h,
    f,
    // a user's choice is kept even when it is "as shot", so no later check overrides it
    upright: straight && by !== 'you' ? undefined : { turn, by, original: source },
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
  try {
    const next = await build(blob, img, { ...turn, quarter: ((turn.quarter % 4) + 4) % 4 }, by, photo, original)
    if (photo.url !== original && photo.url !== next.url) URL.revokeObjectURL(photo.url)
    return next
  } finally {
    img.close()
  }
}

/** The turn a photo is shown with now. */
export function turnOf(photo: Photo): Turn {
  return photo.upright?.turn ?? STRAIGHT
}

export interface IngestResult {
  photos: Photo[]
  /** clips this browser could not play, or too short to use */
  skippedVideos: number
  /** files left out: unreadable images, anything past the cap */
  skippedOther: number
}

export async function ingestFiles(files: File[], onProgress: (done: number, total: number) => void): Promise<IngestResult> {
  const images = files.filter((f) => !isVideo(f) && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name)))
  const videos = files.filter(isVideo)
  const list = images.slice(0, MAX_PHOTOS)
  const clips = videos.slice(0, MAX_CLIPS)
  let skippedVideos = 0
  let skippedOther = files.length - images.length - videos.length + (images.length - list.length) + (videos.length - clips.length)
  const photos: Photo[] = []
  let done = 0
  let cursor = 0
  const total = list.length + clips.length
  onProgress(0, total)
  // a few at a time keeps memory flat on phones; phones short on memory or
  // cores decode two at a time, since each full photo is tens of MB decoded
  const nav = navigator as Navigator & { deviceMemory?: number }
  const lean = (nav.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4
  const worker = async () => {
    while (cursor < list.length) {
      const file = list[cursor++]
      try {
        photos.push(await photoFromBlob(file, file.name, file.lastModified))
      } catch {
        skippedOther++
      }
      onProgress(++done, total)
    }
  }
  // clips one at a time, alongside the photos: each holds a video decoder
  const clipWorker = async () => {
    for (const file of clips) {
      try {
        photos.push(await clipFromFile(file, 'p' + nextId++))
      } catch {
        skippedVideos++
      }
      onProgress(++done, total)
    }
  }
  const photoWorkers = (lean ? 2 : 3) - (clips.length ? 1 : 0)
  await Promise.all([clipWorker(), ...Array.from({ length: photoWorkers }, worker)])
  photos.sort((a, b) => a.takenAt - b.takenAt)
  return { photos, skippedVideos, skippedOther }
}
