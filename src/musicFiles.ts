import { LIBRARY, libraryUrl } from './lib/library'
import { reelAudio, type MusicChoice } from './lib/music'

const blobs = new Map<string, Promise<Blob>>()

/** A library track's file, from this app's own public/music folder. Nothing about the user is sent. */
export function loadLibrary(id: string): Promise<Blob> {
  let hit = blobs.get(id)
  if (!hit) {
    const t = LIBRARY.find((x) => x.id === id)
    if (!t) return Promise.reject(new Error('Unknown track'))
    hit = fetch(libraryUrl(t)).then((r) => {
      if (!r.ok) throw new Error('Could not load the music.')
      return r.blob()
    })
    blobs.set(id, hit)
    hit.catch(() => blobs.delete(id))
  }
  return hit
}

/** The music for a reel or story of `ms`, ready to mix in, or null. */
export const audioFor = (m: MusicChoice, ms: number) => reelAudio(m, ms, loadLibrary)
