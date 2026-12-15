/**
 * Canvases that work both on the page and in a worker. The import pipeline
 * reads photos in workers (src/lib/photo.worker.ts), where there is no
 * document, only OffscreenCanvas.
 */
export type Canvas = HTMLCanvasElement | OffscreenCanvas

export function makeCanvas(w: number, h: number): Canvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }
  return new OffscreenCanvas(w, h)
}

export function ctx2d(c: Canvas, opts?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
  // the two context types share every method used here
  return c.getContext('2d', opts) as CanvasRenderingContext2D
}

export function toBlob(c: Canvas, type: string, quality: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality })
  return new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality))
}

export async function toDataUrl(c: Canvas, type: string, quality: number): Promise<string> {
  if ('toDataURL' in c) return c.toDataURL(type, quality)
  const blob = await c.convertToBlob({ type, quality })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${blob.type};base64,${btoa(bin)}`
}

/** Frees a canvas's pixels now rather than at the next collection. */
export function release(c: Canvas) {
  c.width = c.height = 0
}
