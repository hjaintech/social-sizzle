/**
 * Picture fingerprints for spotting two shots of the same thing. The model
 * (MediaPipe Image Embedder, MobileNet V3 small, Apache-2.0) is bundled with
 * the app and runs on the device: no photo pixels go anywhere.
 *
 * A pixel hash misses real retakes: a step to the side or a slight zoom on the
 * same plate changes most of its bits. The model describes what is in the
 * picture, so retakes stay close while different scenes do not.
 */
import modelUrl from '../assets/image_embedder.tflite?url'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'

type Embedder = import('@mediapipe/tasks-vision').ImageEmbedder

let model: Promise<Embedder> | undefined
function load(): Promise<Embedder> {
  model ??= import('@mediapipe/tasks-vision').then(({ ImageEmbedder }) =>
    ImageEmbedder.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' }, runningMode: 'IMAGE', l2Normalize: true, quantize: false },
    ),
  )
  model.catch(() => (model = undefined))
  return model
}

/** Starts loading the model now, so the first photo does not wait for it. */
export function warmEmbedder(): Promise<unknown> {
  return load().catch(() => undefined)
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * A unit-length fingerprint of what the picture shows. Undefined when the model
 * cannot load, so lookalikes fall back to the pixel hash.
 */
export function embed(src: HTMLCanvasElement | OffscreenCanvas | ImageBitmap): Promise<Float32Array | undefined> {
  const run = queue.then(async () => {
    try {
      const v = (await load()).embed(src).embeddings[0]?.floatEmbedding
      return v ? Float32Array.from(v) : undefined
    } catch {
      return undefined
    }
  })
  queue = run
  return run
}

/** Cosine similarity of two unit-length fingerprints: 1 is the same picture. */
export function likeness(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i]
  return s
}
