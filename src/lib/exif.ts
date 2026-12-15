import type { GeoPoint } from '../types'

export interface ExifInfo {
  takenAt?: number
  geo?: GeoPoint
  /** EXIF orientation, 1 to 8. 1 is upright as stored. */
  orientation?: number
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

/**
 * Reads capture time, GPS position and orientation from a photo's EXIF block.
 * JPEG keeps it in an APP1 segment near the start; HEIC/HEIF keeps it as an
 * "Exif" item that the file's meta box points to.
 * Anything unreadable returns {} so the caller can fall back to the file time.
 */
export async function readExif(file: Blob): Promise<ExifInfo> {
  try {
    const head = new DataView(await file.slice(0, 16).arrayBuffer())
    if (head.byteLength >= 4 && head.getUint16(0) === 0xffd8) return await readJpegExif(file)
    if (isHeifHeader(head)) return await readHeifExif(file)
  } catch {
    /* truncated or malformed: treat as no metadata */
  }
  return {}
}

/** Only the first 256 KB is read, which is where cameras put it. */
async function readJpegExif(file: Blob): Promise<ExifInfo> {
  const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer())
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
  return {}
}

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'mif2', 'avif'])

const fourcc = (view: DataView, at: number) =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3))

/** True when the first bytes are an ISO-BMFF "ftyp" box with a HEIF brand. */
export function isHeifHeader(view: DataView): boolean {
  return view.byteLength >= 12 && fourcc(view, 4) === 'ftyp' && HEIF_BRANDS.has(fourcc(view, 8))
}

export async function isHeif(file: Blob): Promise<boolean> {
  try {
    return isHeifHeader(new DataView(await file.slice(0, 16).arrayBuffer()))
  } catch {
    return false
  }
}

const MAX_META = 4 * 1024 * 1024
const MAX_EXIF = 1024 * 1024

interface Box {
  type: string
  /** absolute offset of the payload, and its end */
  start: number
  end: number
}

/** Lists the boxes inside view[from, to). Offsets in the result are relative to the view. */
function childBoxes(view: DataView, from: number, to: number): Box[] {
  const out: Box[] = []
  let off = from
  while (off + 8 <= to) {
    let size = view.getUint32(off)
    let header = 8
    if (size === 1) {
      if (off + 16 > to) break
      size = Number(view.getBigUint64(off + 8))
      header = 16
    } else if (size === 0) size = to - off
    if (size < header) break
    out.push({ type: fourcc(view, off + 4), start: off + header, end: Math.min(off + size, to) })
    off += size
  }
  return out
}

async function readHeifExif(file: Blob): Promise<ExifInfo> {
  // Walk the top-level boxes by reading only their headers, until "meta".
  let off = 0
  let meta: DataView | undefined
  while (off + 8 <= file.size) {
    const h = new DataView(await file.slice(off, off + 16).arrayBuffer())
    let size = h.getUint32(0)
    let header = 8
    if (size === 1) {
      size = Number(h.getBigUint64(8))
      header = 16
    } else if (size === 0) size = file.size - off
    if (size < header) return {}
    if (fourcc(h, 4) === 'meta') {
      if (size > MAX_META) return {}
      meta = new DataView(await file.slice(off + header, off + size).arrayBuffer())
      break
    }
    off += size
  }
  if (!meta) return {}

  // "meta" is a full box: 4 bytes of version and flags before its children.
  const boxes = childBoxes(meta, 4, meta.byteLength)
  const iinf = boxes.find((b) => b.type === 'iinf')
  const iloc = boxes.find((b) => b.type === 'iloc')
  if (!iinf || !iloc) return {}

  // Find the item whose type is "Exif".
  let exifId: number | undefined
  const iinfVersion = meta.getUint8(iinf.start)
  const infeFrom = iinf.start + 4 + (iinfVersion === 0 ? 2 : 4)
  for (const infe of childBoxes(meta, infeFrom, iinf.end)) {
    if (infe.type !== 'infe') continue
    const v = meta.getUint8(infe.start)
    if (v < 2) continue
    const idSize = v === 2 ? 2 : 4
    const id = idSize === 2 ? meta.getUint16(infe.start + 4) : meta.getUint32(infe.start + 4)
    if (fourcc(meta, infe.start + 4 + idSize + 2) === 'Exif') {
      exifId = id
      break
    }
  }
  if (exifId === undefined) return {}

  // Find where that item's bytes are.
  const m = meta
  const uint = (at: number, n: number) =>
    n === 0 ? 0 : n === 1 ? m.getUint8(at) : n === 2 ? m.getUint16(at) : n === 4 ? m.getUint32(at) : Number(m.getBigUint64(at))
  let p = iloc.start
  const ilocVersion = meta.getUint8(p)
  p += 4
  const offsetSize = meta.getUint8(p) >> 4
  const lengthSize = meta.getUint8(p) & 15
  const baseOffsetSize = meta.getUint8(p + 1) >> 4
  const indexSize = ilocVersion >= 1 ? meta.getUint8(p + 1) & 15 : 0
  p += 2
  const itemCount = ilocVersion < 2 ? meta.getUint16(p) : meta.getUint32(p)
  p += ilocVersion < 2 ? 2 : 4
  for (let i = 0; i < itemCount && p < iloc.end; i++) {
    const id = ilocVersion < 2 ? meta.getUint16(p) : meta.getUint32(p)
    p += ilocVersion < 2 ? 2 : 4
    let method = 0
    if (ilocVersion >= 1) {
      method = meta.getUint16(p) & 15
      p += 2
    }
    p += 2 // data_reference_index
    const baseOffset = uint(p, baseOffsetSize)
    p += baseOffsetSize
    const extents = meta.getUint16(p)
    p += 2
    const parts: { offset: number; length: number }[] = []
    for (let e = 0; e < extents; e++) {
      p += indexSize
      const offset = uint(p, offsetSize)
      p += offsetSize
      const length = uint(p, lengthSize)
      p += lengthSize
      parts.push({ offset: baseOffset + offset, length })
    }
    if (id !== exifId) continue

    let bytes: Uint8Array
    const total = parts.reduce((n, x) => n + x.length, 0)
    if (!total || total > MAX_EXIF) return {}
    if (method === 0) {
      const chunks = await Promise.all(parts.map((x) => file.slice(x.offset, x.offset + x.length).arrayBuffer()))
      bytes = new Uint8Array(total)
      let at = 0
      for (const c of chunks) {
        bytes.set(new Uint8Array(c), at)
        at += c.byteLength
      }
    } else if (method === 1) {
      const idat = boxes.find((b) => b.type === 'idat')
      if (!idat) return {}
      bytes = new Uint8Array(total)
      let at = 0
      for (const x of parts) {
        bytes.set(new Uint8Array(meta.buffer, meta.byteOffset + idat.start + x.offset, x.length), at)
        at += x.length
      }
    } else return {}

    // The item starts with a 4-byte offset to the TIFF header (past an optional "Exif\0\0").
    const view = new DataView(bytes.buffer)
    const tiff = 4 + view.getUint32(0)
    if (tiff + 8 > view.byteLength) return {}
    return parseTiff(view, tiff)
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
