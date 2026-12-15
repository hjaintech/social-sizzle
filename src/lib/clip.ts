import type { Clip } from '../types'
import { openVideo } from './video'

/**
 * Playback of clips inside the reel and story canvases. The canvas is drawn
 * on a clock; each clip's video element is kept in step with that clock.
 */

const players = new Map<string, Promise<HTMLVideoElement>>()

/** A muted video element for `clip`, parked on the first frame of its stretch. */
export function loadClip(clip: Clip): Promise<HTMLVideoElement> {
  const key = clip.src
  let hit = players.get(key)
  if (!hit) {
    hit = openVideo(clip.src).then(async (v) => {
      v.loop = false
      await park(v, clip.start)
      return v
    })
    hit.catch(() => players.delete(key))
    players.set(key, hit)
  }
  return hit
}

function park(v: HTMLVideoElement, t: number, near = 0.02): Promise<void> {
  if (Math.abs(v.currentTime - t) < near && !v.seeking) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      v.removeEventListener('seeked', done)
      resolve()
    }
    v.addEventListener('seeked', done)
    setTimeout(done, 3000)
    v.currentTime = t
  })
}

/** How far out of step a playing clip may drift before it is pulled back, in seconds. */
const DRIFT = 0.25

/**
 * Puts `v` where the clock says, `at` ms into the shot. Before the shot (a
 * dissolve into it) it waits on its first frame; after its stretch it holds
 * the last frame. Returns whether the element has a frame to draw.
 */
export function syncClip(v: HTMLVideoElement, clip: Clip, at: number, play: boolean): boolean {
  const end = clip.start + clip.length
  const want = Math.min(end, clip.start + Math.max(0, at) / 1000)
  const running = play && at >= 0 && want < end - 0.03
  if (running) {
    if (v.paused) {
      if (Math.abs(v.currentTime - want) > 0.05) v.currentTime = want
      void v.play().catch(() => {})
    } else if (Math.abs(v.currentTime - want) > DRIFT) {
      v.currentTime = want
    }
  } else {
    if (!v.paused) v.pause()
    if (Math.abs(v.currentTime - want) > 0.05 && !v.seeking) v.currentTime = want
  }
  return v.readyState >= 2
}

export function pauseClip(v: HTMLVideoElement) {
  if (!v.paused) v.pause()
}

/**
 * Parks `v` on the exact frame `at` ms into the clip's stretch, for exports
 * drawn frame by frame faster than real time.
 */
export function seekClip(v: HTMLVideoElement, clip: Clip, at: number): Promise<void> {
  if (!v.paused) v.pause()
  const want = Math.min(clip.start + clip.length, clip.start + Math.max(0, at) / 1000)
  return park(v, want, 0.001)
}

/** A clip's frames in order, decoded straight from the file, for exports drawn faster than real time. */
export interface ClipFrames {
  /** The frame showing `at` ms into the stretch. Calls must move forward in time. */
  at(at: number): Promise<HTMLCanvasElement | OffscreenCanvas | null>
  close(): void
}

/**
 * Decodes the clip's stretch frame by frame on the device (WebCodecs, through
 * the bundled reader the MP4 export already uses). Much faster than seeking a
 * video element for every frame. Null where the format or codec is not
 * supported, and the caller seeks instead.
 */
export async function clipFrames(clip: Clip, maxEdge: number): Promise<ClipFrames | null> {
  try {
    const mb = await import('mediabunny')
    const file = await (await fetch(clip.src)).blob()
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) return null
    const s = Math.min(1, maxEdge / Math.max(track.displayWidth, track.displayHeight))
    const sink = new mb.CanvasSink(track, { width: Math.round(track.displayWidth * s), height: Math.round(track.displayHeight * s), fit: 'fill' })
    const end = clip.start + clip.length
    const frames = sink.canvases(clip.start, end + 0.05)
    type Wrapped = { canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number }
    let current: Wrapped | null = null
    let next: Wrapped | null = null
    let done = false
    const pull = async (): Promise<Wrapped | null> => {
      if (done) return null
      const r = await frames.next()
      if (r.done) done = true
      return r.done ? null : r.value
    }
    return {
      async at(at) {
        const t = Math.min(end, clip.start + Math.max(0, at) / 1000)
        current ??= await pull()
        for (;;) {
          next ??= await pull()
          if (!next || next.timestamp > t + 1e-4) break
          current = next
          next = null
        }
        return current?.canvas ?? null
      },
      close() {
        void frames.return(undefined)
      },
    }
  } catch (e) {
    console.warn('Reading clip frames failed, seeking instead', e)
    return null
  }
}
