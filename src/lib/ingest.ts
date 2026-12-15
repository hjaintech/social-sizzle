import type { GeoPoint, Photo } from '../types'
import { measure } from './analyze'
import { isHeif, readExif } from './exif'
import { heicToJpeg } from './heic'
import { clipFromFile, isVideo } from './video'

export const MAX_PHOTOS = 300
/** Clips are read one at a time and each takes a few seconds, so fewer are taken. */
export const MAX_CLIPS = 30
const THUMB_EDGE = 360

let nextId = 1

export interface KnownMeta {
  takenAt?: number
  geo?: GeoPoint
}

async function decode(blob: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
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

/** Turns one image blob into a Photo: thumbnail, measurements, time and place. */
export async function photoFromBlob(blob: Blob, name: string, fileTime: number, known?: KnownMeta): Promise<Photo> {
  const [exif, { img, source }] = await Promise.all([known ? Promise.resolve(known) : readExif(blob), decodeAny(blob)])
  const scale = Math.min(1, THUMB_EDGE / Math.max(img.w, img.h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.w * scale))
  canvas.height = Math.max(1, Math.round(img.h * scale))
  canvas.getContext('2d')!.drawImage(img.src, 0, 0, canvas.width, canvas.height)
  img.close()
  return {
    id: 'p' + nextId++,
    name,
    url: URL.createObjectURL(source),
    thumb: canvas.toDataURL('image/jpeg', 0.72),
    width: img.w,
    height: img.h,
    takenAt: exif.takenAt ?? fileTime,
    hasCaptureTime: exif.takenAt !== undefined,
    geo: exif.geo,
    f: measure(canvas, canvas.width, canvas.height),
  }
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
