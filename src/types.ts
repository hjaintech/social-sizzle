/** What the photos are of. `null` means the app could not tell and asks. */
export type Kind = 'trip' | 'meal' | 'event' | 'party' | 'everyday'
export type Format = 'reel' | 'story' | 'carousel' | 'post'
export type Voice = 'warm' | 'short' | 'guide'

export interface GeoPoint {
  lat: number
  lon: number
}

/** Cheap per-photo measurements, all computed on-device at import. */
export interface Features {
  /** 64-bit difference hash, for spotting lookalikes */
  hash: bigint
  /** variance of the Laplacian: higher is crisper */
  sharpness: number
  /** mean luminance, 0 to 1 */
  brightness: number
  /** Hasler-Suesstrunk colorfulness, roughly 0 to 1 */
  colorfulness: number
  /** where the eye goes: a coarse grid over the photo, background near 0 */
  saliency: Saliency
  /** what the picture shows, as a unit-length vector from the on-device model; missing if it could not run */
  look?: Float32Array
  /** faces and shut eyes, when the photo looked like it had people in it and the check ran */
  eyes?: Eyes
}

/** Counts over the faces big enough to matter: at least a third the size of the largest. */
export interface Eyes {
  faces: number
  /** of those, how many have both eyes shut */
  closed: number
}

/** Row-major grid with the photo's own aspect, `cols` across by `rows` down. */
export interface Saliency {
  cols: number
  rows: number
  data: Float32Array
}

/** The playable part of a video from the dump. Times are seconds into the file. */
export interface Clip {
  /** object URL of the whole video file */
  src: string
  duration: number
  /** the stretch a reel or story plays */
  start: number
  length: number
}

/** One item of the dump: a photo, or a video clip shown by one still frame of it. */
export interface Photo {
  id: string
  name: string
  /** object URL of the full image; for a clip, its poster frame */
  url: string
  /** small JPEG data URL for grids */
  thumb: string
  width: number
  height: number
  /** ms since epoch: capture time when the file carries one, else file time */
  takenAt: number
  hasCaptureTime: boolean
  geo?: GeoPoint
  f: Features
  /** set when this item is a video clip */
  clip?: Clip
  /** set when the photo is shown turned from how the file stores it */
  upright?: Upright
}

/**
 * How a photo is turned to sit upright. Applied in this order: the camera's
 * EXIF orientation (only where the browser does not apply it itself), whole
 * quarter turns, then a small tilt to level a horizon or table edge.
 */
export interface Turn {
  /** EXIF orientation to apply by hand, 1 when the browser already did */
  exif: number
  /** quarter turns clockwise, 0 to 3 */
  quarter: number
  /** degrees clockwise, small; the photo is zoomed so no corner shows */
  tilt: number
}

/** Who decided a turn: the camera tag, the on-device check, the AI check, or the user. */
export type TurnBy = 'camera' | 'photo' | 'ai' | 'you'

export interface Upright {
  turn: Turn
  by: TurnBy
  /** object URL of the file as imported, so a turn can be redone from it */
  original: string
}

/**
 * Why a photo is not in the picks. There is no cap on how many are kept:
 * a photo is only set aside for a reason that can be shown.
 * lookalike: a near copy of a kept shot. eyes: someone's eyes are shut (a
 * lookalike with eyes open is kept instead, or every face in it blinked).
 * dropped: the user took it out.
 */
export type AsideReason = 'lookalike' | 'blurry' | 'dark' | 'eyes' | 'dropped'

export interface LookGroup {
  id: string
  /** best first */
  ids: string[]
  keepId: string
}

export interface Curation {
  /** in capture order */
  keptIds: string[]
  aside: Record<string, AsideReason>
  groups: LookGroup[]
  /** 0 to 1 quality score per photo, relative to this set */
  score: Record<string, number>
}

export interface Place {
  name: string
  /** state or country, used for titles */
  area: string
  country: string
  geo?: GeoPoint
  photoIds: string[]
  start: number
  end: number
}

/**
 * The generic unit the whole app works on: one trip, meal, event or day.
 * Every format and every caption is built from these fields only.
 */
export interface Moment {
  kind: Kind | null
  /**
   * What the set is, in a few words, when none of the fixed kinds says it well
   * ("Sightseeing", "Beach day"). '' or missing means the kind's own label.
   * The kind still decides the questions.
   */
  label?: string
  /** user-given name, e.g. the event's name. Optional. */
  name: string
  places: Place[]
  /** how many kept photos carried a location */
  located: number
  start: number
  end: number
  who: string
  highlight: string
  voice: Voice
}

export interface Chapter {
  id: string
  title: string
  /** short text for stickers and slide labels; '' for none */
  tag: string
  photoIds: string[]
  /** the opening best shot and the closing runner-up, which stand alone */
  role?: 'open' | 'close'
}

export interface Plan {
  chapters: Chapter[]
  /** reel shot order */
  shots: string[]
  /** one photo per story frame, with its sticker text */
  frames: Array<{ photoId: string; sticker: string; label: string }>
  /** photos in the carousel collage, cover first */
  slides: string[]
  /** hero first, then runners-up */
  heroes: string[]
  title: string
}
