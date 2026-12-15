/**
 * Closed-eye check for photos of people. The face model (MediaPipe Face
 * Landmarker, Apache-2.0) is bundled with the app and loaded only the first
 * time a photo looks like it has people in it. It runs on the device: no
 * photo pixels go anywhere.
 */
import type { Eyes } from '../types'
import modelUrl from '../assets/face_landmarker.task?url'
import { warmEmbedder } from './similar'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'

type Landmarker = import('@mediapipe/tasks-vision').FaceLandmarker

/** Long edge the model looks at. Faces smaller than ~1/12 of this are not found, which is fine: they are not the subject. */
export const EYES_EDGE = 960
/** A face counts when it is at least this share of the largest face's area. */
const PROMINENT = 0.3
/** Both blink scores above this and the eyes are shut. Squinting smiles sit lower. */
const SHUT = 0.5

let model: Promise<Landmarker> | undefined
function load(): Promise<Landmarker> {
  // after the embedder, which fetches the same runtime: two fetches at once would both download it
  model ??= Promise.all([import('@mediapipe/tasks-vision'), warmEmbedder()]).then(([{ FaceLandmarker }]) =>
    FaceLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      {
        baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 8,
        outputFaceBlendshapes: true,
        minFaceDetectionConfidence: 0.6,
      },
    ),
  )
  model.catch(() => (model = undefined))
  return model
}

/** Starts loading the model now, so the first photo of people does not wait for it. */
export function warmFaces(): Promise<unknown> {
  return load().catch(() => undefined)
}

/**
 * Share of skin-toned pixels in a small RGBA sample. Cheap, and enough to skip
 * the face model for landscapes and most food, so it never loads for them.
 */
export function skinShare(px: Uint8ClampedArray): number {
  let skin = 0
  const n = px.length / 4
  for (let i = 0; i < n; i++) {
    const r = px[i * 4]
    const g = px[i * 4 + 1]
    const b = px[i * 4 + 2]
    const y = 0.299 * r + 0.587 * g + 0.114 * b
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
    if (y > 50 && y < 240 && cb > 77 && cb < 127 && cr > 135 && cr < 173 && r > g && r > b) skin++
  }
  return skin / Math.max(1, n)
}

/** Photos with less skin than this are not checked. */
export const SKIN_MIN = 0.01

// The model is synchronous and not re-entrant across awaits; one photo at a time.
let queue: Promise<unknown> = Promise.resolve()

/**
 * Finds faces and whether their eyes are shut. Returns undefined when the
 * model cannot load, so a failure only means the check is skipped.
 */
export function checkEyes(src: HTMLCanvasElement | OffscreenCanvas | ImageBitmap): Promise<Eyes | undefined> {
  const run = queue.then(async () => {
    try {
      return judge(await load(), src)
    } catch {
      return undefined
    }
  })
  queue = run
  return run
}

function judge(lm: Landmarker, src: HTMLCanvasElement | OffscreenCanvas | ImageBitmap): Eyes {
  const res = lm.detect(src)
  const faces = res.faceLandmarks.map((pts, i) => {
    let x0 = 1
    let y0 = 1
    let x1 = 0
    let y1 = 0
    for (const p of pts) {
      x0 = Math.min(x0, p.x)
      y0 = Math.min(y0, p.y)
      x1 = Math.max(x1, p.x)
      y1 = Math.max(y1, p.y)
    }
    const cats = res.faceBlendshapes[i]?.categories ?? []
    const blink = (name: string) => cats.find((c) => c.categoryName === name)?.score ?? 0
    return { area: (x1 - x0) * (y1 - y0), shut: blink('eyeBlinkLeft') > SHUT && blink('eyeBlinkRight') > SHUT }
  })
  const largest = Math.max(0, ...faces.map((f) => f.area))
  const prominent = faces.filter((f) => f.area >= largest * PROMINENT)
  return { faces: prominent.length, closed: prominent.filter((f) => f.shut).length }
}
