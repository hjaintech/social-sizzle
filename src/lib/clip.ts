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

function park(v: HTMLVideoElement, t: number): Promise<void> {
  if (Math.abs(v.currentTime - t) < 0.02) return Promise.resolve()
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
