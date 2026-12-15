import type { Features, Turn, TurnBy } from '../types'
import { measure } from './analyze'
import { ctx2d, release, toBlob, toDataUrl, type Canvas } from './canvas'
import { EYES_EDGE, SKIN_MIN, skinShare } from './eyes'
import { drawTurned, isStraight, STRAIGHT, tiltFix, turnedSize, type Decoded } from './upright'

/**
 * The pixel work of reading one photo: thumbnail, measurements, tilt, and the
 * small copies the two on-device models look at. It needs no document, so it
 * runs in the import workers (photo.worker.ts) as well as on the page; the
 * models themselves run afterwards, on the page (see ingest.ts).
 */

export const THUMB_EDGE = 360
/** Long edge of a turned copy. Instagram never shows more than 1080 across. */
const TURNED_EDGE = 4096

/** What the models look at: a canvas on the page, a bitmap when sent from a worker. */
export type ModelInput = Canvas | ImageBitmap

export interface Prepared {
  turn: Turn
  by: TurnBy
  /** size once turned */
  width: number
  height: number
  /** every measurement except the two from the models */
  f: Features
  /** small JPEG data URL for grids */
  thumb: string
  /** what the picture-fingerprint model reads */
  look: ModelInput
  /** what the face model reads; only when the photo looks like it has people in it */
  eyesView?: ModelInput
  /** the full photo drawn turned, when it is not shown as stored */
  turned?: Blob
}

/**
 * How a photo is first turned: by the EXIF tag where the decoder did not
 * apply it (`byHand`, else 1), then levelled if the shot is tilted.
 */
export function firstTurn(img: Decoded, byHand: number): { turn: Turn; by: TurnBy } {
  let turn: Turn = { ...STRAIGHT, exif: byHand }
  const probe = drawTurned(img.src, img.w, img.h, turn, THUMB_EDGE)
  const tilt = tiltFix(probe)
  release(probe)
  if (tilt) turn = { ...turn, tilt }
  return { turn, by: tilt ? 'photo' : 'camera' }
}

export async function prepare(img: Decoded, turn: Turn, by: TurnBy): Promise<Prepared> {
  const thumb = drawTurned(img.src, img.w, img.h, turn, THUMB_EDGE)
  const size = turnedSize(img.w, img.h, turn)
  let turned: Blob | undefined
  if (!isStraight(turn)) {
    // the turned copy is what every screen and export draws, so they all agree
    const full = drawTurned(img.src, img.w, img.h, turn, TURNED_EDGE)
    turned = await toBlob(full, 'image/jpeg', 0.92)
    release(full)
  }
  const f = measure(thumb, thumb.width, thumb.height)
  // closed eyes: the face model needs more pixels than the thumbnail, and runs only for photos with people in them
  const px = ctx2d(thumb, { willReadFrequently: true }).getImageData(0, 0, thumb.width, thumb.height).data
  const eyesView = skinShare(px) >= SKIN_MIN ? drawTurned(img.src, img.w, img.h, turn, EYES_EDGE) : undefined
  return {
    turn,
    by,
    width: size.w,
    height: size.h,
    f,
    thumb: await toDataUrl(thumb, 'image/jpeg', 0.72),
    look: thumb,
    eyesView,
    turned,
  }
}

/** Whether OffscreenCanvas can draw here, which the import workers need. */
export function canDrawOffscreen(): boolean {
  try {
    return typeof OffscreenCanvas !== 'undefined' && !!new OffscreenCanvas(1, 1).getContext('2d')
  } catch {
    return false
  }
}
