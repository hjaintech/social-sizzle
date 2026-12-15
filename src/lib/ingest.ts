import type { GeoPoint, Photo } from '../types'
import { measure } from './analyze'
import { isHeif, readExif } from './exif'
import { checkEyes, EYES_EDGE, SKIN_MIN, skinShare } from './eyes'
import { heicToJpeg } from './heic'

export const MAX_PHOTOS = 300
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
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img.src, 0, 0, canvas.width, canvas.height)
  // the face model needs more pixels than the thumbnail; only for photos with people in them
  let faceView: HTMLCanvasElement | undefined
  if (skinShare(ctx.getImageData(0, 0, canvas.width, canvas.height).data) >= SKIN_MIN) {
    const s = Math.min(1, EYES_EDGE / Math.max(img.w, img.h))
    faceView = document.createElement('canvas')
    faceView.width = Math.max(1, Math.round(img.w * s))
    faceView.height = Math.max(1, Math.round(img.h * s))
    faceView.getContext('2d')!.drawImage(img.src, 0, 0, faceView.width, faceView.height)
  }
  img.close()
  const f = measure(canvas, canvas.width, canvas.height)
  if (faceView) f.eyes = await checkEyes(faceView)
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
    f,
  }
}

export interface IngestResult {
  photos: Photo[]
  /** files left out: videos, unreadable images, anything past the cap */
  skippedVideos: number
  skippedOther: number
}

export async function ingestFiles(files: File[], onProgress: (done: number, total: number) => void): Promise<IngestResult> {
  const images = files.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name))
  const skippedVideos = files.filter((f) => f.type.startsWith('video/')).length
  const list = images.slice(0, MAX_PHOTOS)
  let skippedOther = files.length - images.length - skippedVideos + (images.length - list.length)
  const photos: Photo[] = []
  let done = 0
  let cursor = 0
  onProgress(0, list.length)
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
      onProgress(++done, list.length)
    }
  }
  await Promise.all(lean ? [worker(), worker()] : [worker(), worker(), worker()])
  photos.sort((a, b) => a.takenAt - b.takenAt)
  return { photos, skippedVideos, skippedOther }
}
