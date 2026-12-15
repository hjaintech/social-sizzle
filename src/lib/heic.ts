/**
 * HEIC/HEIF decoding for browsers that cannot show it themselves (everything
 * except Safari). The decoder is libheif compiled to WebAssembly, bundled with
 * the app and loaded only the first time a HEIC photo needs it. It runs on the
 * device: no photo bytes go anywhere.
 */

/** Longest edge of the converted image; far more than any Instagram format needs. */
const MAX_EDGE = 4096

interface HeifImage {
  get_width(): number
  get_height(): number
  is_primary(): boolean
  display(target: ImageData, done: (out: ImageData | null) => void): void
  free(): void
}
interface Libheif {
  HeifDecoder: new () => { decoder: unknown; decode(data: Uint8Array): HeifImage[] }
  heif_context_free(ctx: unknown): void
}

let lib: Promise<Libheif> | undefined
function load(): Promise<Libheif> {
  lib ??= import('libheif-js/libheif-wasm/libheif-bundle.mjs').then(
    ({ default: factory }) =>
      new Promise<Libheif>((resolve, reject) => {
        // The runtime may finish starting before or after the factory returns.
        let ready = false
        let mod: unknown
        mod = factory({
          onRuntimeInitialized: () => {
            ready = true
            if (mod) resolve(mod as Libheif)
          },
          onAbort: (why: unknown) => reject(new Error('HEIC decoder failed to start: ' + String(why))),
        })
        if (ready) resolve(mod as Libheif)
      }),
  )
  lib.catch(() => (lib = undefined))
  return lib
}

// One at a time: a decoded 12 MP photo is ~50 MB, and phones run out fast.
let queue: Promise<unknown> = Promise.resolve()

/** Decodes a HEIC/HEIF blob to a JPEG blob that every browser can draw. */
export function heicToJpeg(blob: Blob): Promise<Blob> {
  const run = queue.then(() => convert(blob))
  queue = run.catch(() => undefined)
  return run
}

async function convert(blob: Blob): Promise<Blob> {
  const [libheif, bytes] = await Promise.all([load(), blob.arrayBuffer()])
  const decoder = new libheif.HeifDecoder()
  const images = decoder.decode(new Uint8Array(bytes))
  try {
    const image = images.find((i) => i.is_primary()) ?? images[0]
    if (!image) throw new Error('No image in HEIC file')
    const w = image.get_width()
    const h = image.get_height()
    const full = document.createElement('canvas')
    full.width = w
    full.height = h
    const ctx = full.getContext('2d')!
    const data = ctx.createImageData(w, h)
    await new Promise<void>((resolve, reject) =>
      image.display(data, (out) => (out ? resolve() : reject(new Error('HEIC decode failed')))),
    )
    ctx.putImageData(data, 0, 0)

    let out = full
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h))
    if (scale < 1) {
      out = document.createElement('canvas')
      out.width = Math.round(w * scale)
      out.height = Math.round(h * scale)
      const c = out.getContext('2d')!
      c.imageSmoothingQuality = 'high'
      c.drawImage(full, 0, 0, out.width, out.height)
      full.width = full.height = 0
    }
    return await new Promise<Blob>((resolve, reject) =>
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('HEIC convert failed'))), 'image/jpeg', 0.92),
    )
  } finally {
    images.forEach((i) => i.free())
    libheif.heif_context_free(decoder.decoder)
  }
}
