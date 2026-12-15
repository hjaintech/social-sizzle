import json, sys
a = json.load(open(sys.argv[1]))
def pct(key):
    vals = sorted(t[key] for t in a)
    return {t['id']: vals.index(t[key]) / (len(vals) - 1) for t in a}
L, B, C = pct('loud'), pct('busy'), pct('centroid')
lines = []
for t in a:
    e = 0.5 * L[t['id']] + 0.35 * B[t['id']] + 0.15 * C[t['id']]
    lines.append("  { id: '%s', title: %s, album: %s, kinds: [%s], moods: [%s], energy: %.2f, from: %s },"
      % (t['id'], json.dumps(t['title']), json.dumps(t['album']), ', '.join("'%s'" % k for k in t['kinds']), ', '.join("'%s'" % m for m in t['moods']), e, t['start']))
print("""/**
 * The bundled music library: 45-second excerpts of tracks by Kevin MacLeod
 * (incompetech.com), licensed under Creative Commons Attribution 4.0. The
 * licence lets anyone use, cut and share them, commercially too, as long as
 * the credit (creditLine) goes with the post. Files live in public/music/.
 *
 * kinds and moods were tagged by hand; energy (0 calm to 1 lively) was
 * measured from the excerpt's loudness, busyness and brightness, as a rank
 * within this library. `from` is where the excerpt starts in the original, in
 * seconds. Generated from the source files; see public/music/README.md.
 */
import type { Kind } from '../types'

export type Mood = 'bright' | 'warm' | 'chill' | 'playful' | 'groovy' | 'night' | 'dreamy' | 'epic' | 'india' | 'folk' | 'filmi' | 'classical'

export interface LibraryTrack {
  id: string
  title: string
  album: string
  kinds: Kind[]
  moods: Mood[]
  energy: number
  from: number
}

export const LIBRARY_ARTIST = 'Kevin MacLeod'
export const EXCERPT_SECONDS = 45

export const LIBRARY: LibraryTrack[] = [""")
print('\n'.join(lines))
print("""]

export const libraryUrl = (t: LibraryTrack) => `${import.meta.env.BASE_URL}music/${t.id}.mp3`

/** The credit the licence asks for, for the caption or the last story frame. */
export function creditLine(t: LibraryTrack): string {
  return `Music: "${t.title}" by ${LIBRARY_ARTIST} (incompetech.com), CC BY 4.0, excerpt`
}""")
