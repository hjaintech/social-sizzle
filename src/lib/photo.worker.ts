/// <reference lib="webworker" />
/**
 * Reads photos off the page's thread, a few at a time in parallel: decode,
 * EXIF, tilt, thumbnail and measurements (prepare.ts). Nothing leaves the
 * device; the file comes from the page and the results go back to it.
 */
import { readExif, type ExifInfo } from './exif'
import { firstTurn, prepare } from './prepare'
import { orientationHonored, type Decoded } from './upright'
import type { KnownMeta } from './ingest'

export interface PhotoJob {
  job: number
  file: Blob
  known?: KnownMeta
}

export type PhotoReply =
  | { job: number; ok: true; exif: ExifInfo; prepared: import('./prepare').Prepared }
  | { job: number; ok: false }

async function decode(blob: Blob): Promise<Decoded> {
  const bmp = await createImageBitmap(blob)
  return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() }
}

const scope = self as unknown as DedicatedWorkerGlobalScope

scope.onmessage = async (e: MessageEvent<PhotoJob>) => {
  const { job, file, known } = e.data
  try {
    const [exif, img] = await Promise.all([known ? Promise.resolve<ExifInfo>(known) : readExif(file), decode(file)])
    try {
      const tag = exif.orientation ?? 1
      const byHand = tag !== 1 && !(await orientationHonored(decode)) ? tag : 1
      const { turn, by } = firstTurn(img, byHand)
      const p = await prepare(img, turn, by)
      // canvases cannot cross to the page; their pixels can, without a copy
      const look = (p.look as OffscreenCanvas).transferToImageBitmap()
      const eyesView = p.eyesView && (p.eyesView as OffscreenCanvas).transferToImageBitmap()
      const reply: PhotoReply = { job, ok: true, exif, prepared: { ...p, look, eyesView } }
      scope.postMessage(reply, eyesView ? [look, eyesView] : [look])
    } finally {
      img.close()
    }
  } catch {
    // the page reads it instead: HEIC outside Safari, or a format only <img> decodes
    scope.postMessage({ job, ok: false } satisfies PhotoReply)
  }
}
