import type { GeoPoint } from '../types'

export interface ExifInfo {
  takenAt?: number
  geo?: GeoPoint
  /** EXIF orientation, 1 to 8. 1 is upright as stored. */
  orientation?: number
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

/**
 * Reads capture time, GPS position and orientation from a JPEG's EXIF block.
 * Only the first 256 KB is read, which is where cameras put it.
 * Anything unreadable returns {} so the caller can fall back to the file time.
 */
export async function readExif(file: Blob): Promise<ExifInfo> {
  try {
    const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer())
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return {}
    let off = 2
    while (off + 4 <= view.byteLength) {
      const marker = view.getUint16(off)
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break
      const size = view.getUint16(off + 2)
      // APP1 segment that starts with "Exif\0\0"
      if (marker === 0xffe1 && off + 10 <= view.byteLength && view.getUint32(off + 4) === 0x45786966) {
        return parseTiff(view, off + 10)
      }
      off += 2 + size
    }
  } catch {
    /* truncated or malformed: treat as no metadata */
  }
  return {}
}

function parseTiff(view: DataView, base: number): ExifInfo {
  const little = view.getUint16(base) === 0x4949
  const u16 = (o: number) => view.getUint16(o, little)
  const u32 = (o: number) => view.getUint32(o, little)

  type Entry = { type: number; count: number; at: number }
  const readIfd = (offset: number): Map<number, Entry> => {
    const out = new Map<number, Entry>()
    const start = base + offset
    const n = u16(start)
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12
      const type = u16(e + 2)
      const count = u32(e + 4)
      const inline = (TYPE_SIZE[type] ?? 1) * count <= 4
      out.set(u16(e), { type, count, at: inline ? e + 8 : base + u32(e + 8) })
    }
    return out
  }
  const ascii = (e: Entry) => {
    let s = ''
    for (let i = 0; i < e.count; i++) {
      const c = view.getUint8(e.at + i)
      if (c === 0) break
      s += String.fromCharCode(c)
    }
    return s
  }
  const rational = (at: number) => {
    const den = u32(at + 4)
    return den === 0 ? 0 : u32(at) / den
  }
  const degrees = (e: Entry) => rational(e.at) + rational(e.at + 8) / 60 + rational(e.at + 16) / 3600

  const info: ExifInfo = {}
  const ifd0 = readIfd(u32(base + 4))

  const orient = ifd0.get(0x0112)
  if (orient && orient.type === 3) {
    const o = u16(orient.at)
    if (o >= 1 && o <= 8) info.orientation = o
  }

  // "YYYY:MM:DD HH:MM:SS", local to where the photo was taken
  const exifPtr = ifd0.get(0x8769)
  const sub = exifPtr ? readIfd(u32(exifPtr.at)) : undefined
  const dateEntry = sub?.get(0x9003) ?? sub?.get(0x9004) ?? ifd0.get(0x0132)
  if (dateEntry) {
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(ascii(dateEntry))
    if (m) {
      const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
      if (Number.isFinite(t) && +m[1] > 1990) info.takenAt = t
    }
  }

  const gpsPtr = ifd0.get(0x8825)
  if (gpsPtr) {
    const gps = readIfd(u32(gpsPtr.at))
    const latRef = gps.get(1)
    const lat = gps.get(2)
    const lonRef = gps.get(3)
    const lon = gps.get(4)
    if (latRef && lat && lonRef && lon && lat.count === 3 && lon.count === 3) {
      const la = degrees(lat) * (ascii(latRef).toUpperCase() === 'S' ? -1 : 1)
      const lo = degrees(lon) * (ascii(lonRef).toUpperCase() === 'W' ? -1 : 1)
      const valid = Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180
      if (valid && !(la === 0 && lo === 0)) info.geo = { lat: la, lon: lo }
    }
  }
  return info
}
