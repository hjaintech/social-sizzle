/**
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

export const LIBRARY: LibraryTrack[] = [
  { id: 'somewhere-sunny', title: "Somewhere Sunny", album: "Somewhere Sunny", kinds: ['trip', 'everyday'], moods: ['bright', 'warm'], energy: 0.20, from: 0.5 },
  { id: 'happy-alley', title: "Happy Alley", album: "Somewhere Sunny", kinds: ['everyday', 'meal'], moods: ['bright', 'playful'], energy: 0.61, from: 5.0 },
  { id: 'sunshine', title: "Sunshine", album: "Somewhere Sunny", kinds: ['trip', 'everyday'], moods: ['bright'], energy: 0.65, from: 0.0 },
  { id: 'feelin-good', title: "Feelin Good", album: "Happyrock", kinds: ['party', 'event'], moods: ['bright'], energy: 0.38, from: 0.5 },
  { id: 'beach-bum', title: "Beach Bum", album: "Happyrock", kinds: ['trip'], moods: ['bright', 'warm'], energy: 0.43, from: 0.5 },
  { id: 'happy-bee', title: "Happy Bee", album: "Happyrock", kinds: ['event', 'everyday'], moods: ['bright', 'playful'], energy: 0.85, from: 0.0 },
  { id: 'summer-day', title: "Summer Day", album: "Reunited", kinds: ['trip', 'everyday'], moods: ['bright', 'warm'], energy: 0.27, from: 0.0 },
  { id: 'easy-lemon', title: "Easy Lemon", album: "Reunited", kinds: ['everyday', 'meal'], moods: ['warm', 'chill'], energy: 0.31, from: 0.0 },
  { id: 'bicycle', title: "Bicycle", album: "Reunited", kinds: ['everyday', 'trip'], moods: ['playful'], energy: 0.33, from: 3.0 },
  { id: 'porch-swing-days', title: "Porch Swing Days", album: "Reunited", kinds: ['meal', 'everyday'], moods: ['warm', 'chill', 'folk'], energy: 0.45, from: 0.0 },
  { id: 'upbeat-forever', title: "Upbeat Forever", album: "Maccary Bay", kinds: ['party', 'event'], moods: ['bright'], energy: 0.90, from: 1.0 },
  { id: 'casa-bossa-nova', title: "Casa Bossa Nova", album: "Maccary Bay", kinds: ['meal'], moods: ['chill', 'warm'], energy: 0.47, from: 1.5 },
  { id: 'cuban-sandwich', title: "Cuban Sandwich", album: "Maccary Bay", kinds: ['meal', 'party'], moods: ['groovy', 'warm'], energy: 0.67, from: 0.0 },
  { id: 'wallpaper', title: "Wallpaper", album: "Light Electronic", kinds: ['everyday', 'trip'], moods: ['bright'], energy: 0.57, from: 0.0 },
  { id: 'cipher', title: "Cipher", album: "Light Electronic", kinds: ['event', 'party'], moods: ['groovy', 'night'], energy: 0.42, from: 13.0 },
  { id: 'super-friendly', title: "Super Friendly", album: "Light Electronic", kinds: ['everyday'], moods: ['playful'], energy: 0.32, from: 2.0 },
  { id: 'rollin-at-5', title: "Rollin At 5", album: "Light Electronic", kinds: ['event', 'everyday'], moods: ['groovy'], energy: 0.41, from: 0.0 },
  { id: 'airport-lounge', title: "Airport Lounge", album: "Disco Ultralounge", kinds: ['trip'], moods: ['chill'], energy: 0.41, from: 0.0 },
  { id: 'chill', title: "Chill", album: "Disco Ultralounge", kinds: ['meal', 'everyday'], moods: ['chill', 'night'], energy: 0.30, from: 0.0 },
  { id: 'who-likes-to-party', title: "Who Likes to Party", album: "Disco Ultralounge", kinds: ['party'], moods: ['groovy'], energy: 0.90, from: 0.0 },
  { id: 'daybreak', title: "Daybreak", album: "Disco Ultralounge", kinds: ['trip', 'everyday'], moods: ['dreamy'], energy: 0.02, from: 0.5 },
  { id: 'vegas-glitz', title: "Vegas Glitz", album: "Disco Ultralounge", kinds: ['party'], moods: ['night', 'groovy'], energy: 0.44, from: 0.5 },
  { id: 'local-forecast', title: "Local Forecast", album: "Groovy", kinds: ['everyday', 'meal'], moods: ['groovy', 'bright'], energy: 0.76, from: 0.0 },
  { id: 'sidewalk-shade', title: "Sidewalk Shade", album: "Groovy", kinds: ['everyday', 'meal'], moods: ['chill'], energy: 0.32, from: 0.0 },
  { id: 'bossabossa', title: "BossaBossa", album: "Groovy", kinds: ['meal'], moods: ['warm', 'groovy'], energy: 0.38, from: 1.0 },
  { id: 'jazz-brunch', title: "Jazz Brunch", album: "Teh Jazzes", kinds: ['meal'], moods: ['warm'], energy: 0.36, from: 1.0 },
  { id: 'bossa-antigua', title: "Bossa Antigua", album: "Teh Jazzes", kinds: ['meal'], moods: ['chill', 'warm'], energy: 0.17, from: 0.0 },
  { id: 'apero-hour', title: "Apero Hour", album: "Teh Jazzes", kinds: ['meal'], moods: ['warm', 'night'], energy: 0.31, from: 0.0 },
  { id: 'samba-isobel', title: "Samba Isobel", album: "Teh Jazzes", kinds: ['meal', 'party'], moods: ['warm', 'groovy'], energy: 0.55, from: 0.0 },
  { id: 'beachfront-celebration', title: "Beachfront Celebration", album: "Latinesque", kinds: ['trip', 'party'], moods: ['bright'], energy: 0.86, from: 0.0 },
  { id: 'laid-back-guitars', title: "Laid Back Guitars", album: "Latinesque", kinds: ['trip', 'everyday'], moods: ['chill', 'warm'], energy: 0.28, from: 0.0 },
  { id: 'chee-zee-beach', title: "Chee Zee Beach", album: "Latinesque", kinds: ['trip'], moods: ['bright', 'playful'], energy: 0.55, from: 0.0 },
  { id: 'funkorama', title: "Funkorama", album: "Funkorama", kinds: ['party'], moods: ['groovy'], energy: 0.55, from: 8.5 },
  { id: 'hustle', title: "Hustle", album: "Funkorama", kinds: ['party', 'event'], moods: ['groovy'], energy: 0.72, from: 0.0 },
  { id: 'enter-the-party', title: "Enter the Party", album: "Medium Electronic", kinds: ['party'], moods: ['night', 'groovy'], energy: 0.51, from: 1.5 },
  { id: 'early-riser', title: "Early Riser", album: "Medium Electronic", kinds: ['trip', 'everyday'], moods: ['bright'], energy: 0.77, from: 0.0 },
  { id: 'street-party', title: "Street Party", album: "Miami Nights", kinds: ['party'], moods: ['night'], energy: 0.87, from: 0.0 },
  { id: 'beach-party', title: "Beach Party", album: "Reggae & Ska", kinds: ['trip', 'party'], moods: ['warm', 'bright'], energy: 0.72, from: 0.0 },
  { id: 'city-sunshine', title: "City Sunshine", album: "Spring Chicken", kinds: ['trip', 'everyday'], moods: ['bright'], energy: 0.48, from: 22.0 },
  { id: 'breaking-bollywood', title: "Breaking Bollywood", album: "Spring Chicken", kinds: ['party', 'event', 'trip'], moods: ['india', 'playful', 'filmi'], energy: 0.81, from: 27.0 },
  { id: 'jalandhar', title: "Jalandhar", album: "Vadodara", kinds: ['trip', 'event', 'meal'], moods: ['india', 'folk'], energy: 0.79, from: 0.0 },
  { id: 'himalayan-atmosphere', title: "Himalayan Atmosphere", album: "Vadodara", kinds: ['trip'], moods: ['india', 'dreamy', 'classical'], energy: 0.29, from: 0.0 },
  { id: 'majestic-hills', title: "Majestic Hills", album: "Aspiring", kinds: ['trip'], moods: ['epic'], energy: 0.47, from: 2.0 },
  { id: 'americana', title: "Americana", album: "Aspiring", kinds: ['trip'], moods: ['epic', 'warm'], energy: 0.38, from: 2.0 },
  { id: 'dreamlike', title: "Dreamlike", album: "Wonders", kinds: ['everyday', 'trip'], moods: ['dreamy'], energy: 0.29, from: 2.0 },
  { id: 'cherry-blossom', title: "Cherry Blossom", album: "Wonders", kinds: ['everyday'], moods: ['dreamy', 'chill'], energy: 0.34, from: 1.0 },
  { id: 'exhilarate', title: "Exhilarate", album: "Exhilarate", kinds: ['event'], moods: ['epic'], energy: 0.97, from: 0.0 },
  { id: 'highlight-reel', title: "Highlight Reel", album: "Take the Lead", kinds: ['event'], moods: ['epic'], energy: 0.38, from: 0.0 },
  { id: 'carpe-diem', title: "Carpe Diem", album: "Carpe Diem", kinds: ['everyday'], moods: ['playful'], energy: 0.57, from: 9.5 },
  { id: 'cottages', title: "Cottages", album: "Magic Scout: A Calm Experience", kinds: ['everyday'], moods: ['chill', 'dreamy'], energy: 0.12, from: 0.0 },
  { id: 'dhaka', title: "Dhaka", album: "Vadodara", kinds: ['trip', 'meal', 'everyday'], moods: ['india', 'chill', 'classical'], energy: 0.28, from: 11.0 },
  { id: 'vadodara', title: "Vadodara", album: "Vadodara", kinds: ['trip', 'everyday'], moods: ['india', 'dreamy', 'classical'], energy: 0.86, from: 2.0 },
  { id: 'opium', title: "Opium", album: "Vadodara", kinds: ['meal', 'everyday', 'trip'], moods: ['india', 'chill', 'classical'], energy: 0.47, from: 1.5 },
]

export const libraryUrl = (t: LibraryTrack) => `${import.meta.env.BASE_URL}music/${t.id}.mp3`

/** The credit the licence asks for, for the caption or the last story frame. */
export function creditLine(t: LibraryTrack): string {
  return `Music: "${t.title}" by ${LIBRARY_ARTIST} (incompetech.com), CC BY 4.0, excerpt`
}
