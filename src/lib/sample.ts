import type { GeoPoint, Photo } from '../types'
import { photoFromBlob } from './ingest'

/**
 * Drawn-in-the-browser sample sets, so the whole flow can be tried without a
 * camera roll. Each set includes lookalikes, a blurry shot and a dark shot on
 * purpose, and carries the time and place a real photo would.
 */
export type SampleId = 'trip' | 'meal' | 'event'
type Scene = 'hills' | 'tea' | 'lake' | 'beach' | 'sunset' | 'city' | 'food' | 'room' | 'stage' | 'crowd' | 'confetti'

interface Shot {
  scene: Scene
  seed: number
  /** small offset, to make a near-duplicate of the same seed */
  shift?: number
  blur?: boolean
  dark?: boolean
  portrait?: boolean
  /** degrees the camera was off level, clockwise; the app should straighten it */
  tilt?: number
  /** hours after the set's start */
  at: number
  geo?: GeoPoint
}

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gradient(ctx: CanvasRenderingContext2D, w: number, h: number, stops: string[]) {
  const g = ctx.createLinearGradient(0, 0, 0, h)
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
}

function ridge(ctx: CanvasRenderingContext2D, w: number, h: number, base: number, amp: number, color: string, r: () => number) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(0, h)
  const phase = r() * 6
  for (let x = 0; x <= w; x += w / 24) {
    ctx.lineTo(x, base - amp * (0.6 * Math.sin(x / (w / 5) + phase) + 0.4 * Math.sin(x / (w / 11) + phase * 2)))
  }
  ctx.lineTo(w, h)
  ctx.fill()
}

function paint(ctx: CanvasRenderingContext2D, w: number, h: number, scene: Scene, seed: number) {
  const r = rng(seed)
  const disc = (x: number, y: number, rad: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, rad, 0, Math.PI * 2)
    ctx.fill()
  }
  switch (scene) {
    case 'hills':
      gradient(ctx, w, h, ['#6fb1e8', '#cfe6f7'])
      disc(w * (0.2 + r() * 0.6), h * 0.2, h * 0.06, '#fff7d6')
      ridge(ctx, w, h, h * 0.55, h * 0.12, '#7d93b8', r)
      ridge(ctx, w, h, h * 0.68, h * 0.1, '#4d6a8f', r)
      ridge(ctx, w, h, h * 0.82, h * 0.08, '#2f4a3a', r)
      break
    case 'tea':
      gradient(ctx, w, h, ['#bfe3c0', '#e9f5d8'])
      for (let i = 0; i < 9; i++) ridge(ctx, w, h, h * (0.3 + i * 0.085), h * 0.05, i % 2 ? '#2f7d46' : '#3f9a57', r)
      break
    case 'lake':
      gradient(ctx, w, h, ['#9fd0ea', '#e6f3f8'])
      ridge(ctx, w, h, h * 0.5, h * 0.1, '#3f6f5a', r)
      ctx.fillStyle = '#2f7fa6'
      ctx.fillRect(0, h * 0.56, w, h * 0.44)
      ctx.fillStyle = 'rgba(255,255,255,0.35)'
      for (let i = 0; i < 14; i++) ctx.fillRect(r() * w, h * (0.6 + r() * 0.36), w * (0.05 + r() * 0.12), h * 0.006)
      ctx.fillStyle = '#5a3b22'
      ctx.fillRect(w * (0.3 + r() * 0.3), h * 0.72, w * 0.16, h * 0.03)
      break
    case 'beach':
      gradient(ctx, w, h, ['#4aa3e0', '#bfe4f5'])
      disc(w * (0.15 + r() * 0.2), h * 0.2, h * 0.07, '#fffbe0')
      ctx.fillStyle = '#1f8fb0'
      ctx.fillRect(0, h * 0.5, w, h * 0.16)
      ctx.fillStyle = '#f1dba8'
      ctx.fillRect(0, h * 0.66, w, h * 0.34)
      ctx.fillStyle = '#ff5aa8'
      ctx.fillRect(w * (0.55 + r() * 0.2), h * 0.74, w * 0.12, h * 0.035)
      break
    case 'sunset':
      gradient(ctx, w, h, ['#ff8a3d', '#f2685a', '#8d3f6e'])
      disc(w * (0.4 + r() * 0.2), h * 0.52, h * 0.11, '#ffe08a')
      ctx.fillStyle = '#2a1b3d'
      ctx.fillRect(0, h * 0.62, w, h * 0.38)
      ctx.fillStyle = '#17101f'
      for (let i = 0; i < 3; i++) {
        const x = w * (0.1 + r() * 0.8)
        ctx.fillRect(x, h * 0.4, w * 0.012, h * 0.24)
        disc(x, h * 0.4, h * 0.05, '#17101f')
      }
      break
    case 'city':
      gradient(ctx, w, h, ['#141a3a', '#2a2150'])
      for (let i = 0; i < 11; i++) {
        const bw = w * (0.06 + r() * 0.06)
        const bh = h * (0.25 + r() * 0.45)
        const x = (i / 11) * w
        ctx.fillStyle = '#0c0f22'
        ctx.fillRect(x, h - bh, bw, bh)
        ctx.fillStyle = '#ffd66b'
        for (let k = 0; k < 10; k++) if (r() > 0.4) ctx.fillRect(x + bw * (0.15 + 0.5 * (k % 2)), h - bh + bh * 0.08 * (1 + Math.floor(k / 2) * 2), bw * 0.2, bh * 0.05)
      }
      break
    case 'food':
      gradient(ctx, w, h, ['#f3e2c7', '#e3c49b'])
      for (let i = 0; i < 2; i++) {
        const x = w * (0.3 + i * 0.4 + r() * 0.05)
        const y = h * (0.45 + r() * 0.1)
        const rad = Math.min(w, h) * 0.2
        disc(x, y, rad, '#ffffff')
        disc(x, y, rad * 0.72, ['#c8553d', '#e0a43a', '#6a9f4b'][Math.floor(r() * 3)])
        disc(x - rad * 0.2, y - rad * 0.15, rad * 0.25, '#f6d77a')
      }
      break
    case 'room':
      gradient(ctx, w, h, ['#5a2f2a', '#8a4a35'])
      for (let i = 0; i < 5; i++) {
        const x = w * (0.12 + i * 0.19)
        ctx.fillStyle = '#2a1512'
        ctx.fillRect(x - 2, 0, 4, h * (0.2 + r() * 0.1))
        disc(x, h * (0.22 + r() * 0.1), h * 0.045, '#ffd98a')
      }
      ctx.fillStyle = '#3a1f1a'
      ctx.fillRect(0, h * 0.72, w, h * 0.28)
      for (let i = 0; i < 4; i++) disc(w * (0.15 + i * 0.24), h * 0.74, h * 0.07, '#e9d3b0')
      break
    case 'stage':
      gradient(ctx, w, h, ['#0d0b1e', '#1c1438'])
      ctx.fillStyle = '#93dbff'
      ctx.fillRect(w * 0.28, h * 0.18, w * 0.44, h * 0.3)
      ctx.fillStyle = '#17131c'
      for (let i = 0; i < 4; i++) ctx.fillRect(w * 0.33, h * (0.24 + i * 0.05), w * (0.15 + r() * 0.18), h * 0.02)
      ctx.fillStyle = 'rgba(205,245,76,0.22)'
      for (let i = 0; i < 3; i++) {
        const x = w * (0.2 + i * 0.3)
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x - w * 0.12, h * 0.7)
        ctx.lineTo(x + w * 0.12, h * 0.7)
        ctx.fill()
      }
      for (let i = 0; i < 16; i++) disc(w * (i / 16 + r() * 0.03), h * (0.86 + r() * 0.06), h * 0.05, '#07060f')
      break
    case 'crowd':
      gradient(ctx, w, h, ['#e9e0ff', '#c3adff'])
      for (let row = 0; row < 3; row++) {
        for (let i = 0; i < 7 - row; i++) {
          const x = w * ((i + 0.6 + row * 0.5) / 7.5)
          const y = h * (0.42 + row * 0.16)
          ctx.fillStyle = ['#ff5aa8', '#cdf54c', '#93dbff', '#ffe45e', '#ff8b4f'][Math.floor(r() * 5)]
          ctx.fillRect(x - w * 0.05, y, w * 0.1, h * 0.3)
          disc(x, y - h * 0.03, h * 0.055, ['#f1c9a5', '#c68b5e', '#8d5a3b'][Math.floor(r() * 3)])
        }
      }
      break
    case 'confetti':
      gradient(ctx, w, h, ['#fff4e6', '#ffd6ea'])
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = ['#ff5aa8', '#cdf54c', '#93dbff', '#ffe45e', '#c3adff', '#ff8b4f'][Math.floor(r() * 6)]
        ctx.save()
        ctx.translate(r() * w, r() * h)
        ctx.rotate(r() * Math.PI)
        ctx.fillRect(0, 0, w * 0.02, h * 0.008 + r() * h * 0.01)
        ctx.restore()
      }
      break
  }
}

async function shoot(s: Shot): Promise<Blob> {
  const w = s.portrait ? 900 : 1200
  const h = s.portrait ? 1200 : 900
  const base = document.createElement('canvas')
  base.width = w
  base.height = h
  paint(base.getContext('2d')!, w, h, s.scene, s.seed)
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')!
  if (s.blur) ctx.filter = 'blur(9px)'
  const d = s.shift ?? 0
  if (s.tilt) {
    // a crooked hand: the scene turned and filling the frame
    const a = (s.tilt * Math.PI) / 180
    const z = Math.cos(Math.abs(a)) + Math.sin(Math.abs(a)) * Math.max(w / h, h / w)
    ctx.translate(w / 2, h / 2)
    ctx.rotate(a)
    ctx.scale(z, z)
    ctx.translate(-w / 2, -h / 2)
  }
  // a retake: same scene, camera nudged
  ctx.drawImage(base, -d, -d * 0.5, w + d * 2, h + d)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.filter = 'none'
  if (s.dark) {
    ctx.fillStyle = 'rgba(0,0,0,0.9)'
    ctx.fillRect(0, 0, w, h)
  }
  return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('sample failed'))), 'image/jpeg', 0.86))
}

const MUNNAR = { lat: 10.0889, lon: 77.0595 }
const THEKKADY = { lat: 9.6031, lon: 77.1615 }
const VARKALA = { lat: 8.7379, lon: 76.7163 }
const KOCHI = { lat: 9.9312, lon: 76.2673 }
const BENGALURU = { lat: 12.9716, lon: 77.5946 }

const SETS: Record<SampleId, { start: Date; shots: Shot[] }> = {
  trip: {
    start: new Date(2026, 10, 14, 8, 0),
    shots: [
      { scene: 'hills', seed: 11, at: 1, geo: MUNNAR },
      { scene: 'hills', seed: 11, shift: 10, at: 1.01, geo: MUNNAR },
      { scene: 'hills', seed: 11, shift: 18, blur: true, at: 1.02, geo: MUNNAR },
      { scene: 'tea', seed: 21, at: 3, geo: MUNNAR },
      { scene: 'tea', seed: 21, shift: 12, at: 3.02, geo: MUNNAR },
      { scene: 'food', seed: 31, portrait: true, at: 5, geo: MUNNAR },
      { scene: 'hills', seed: 12, at: 26, geo: MUNNAR },
      { scene: 'tea', seed: 22, at: 28 },
      { scene: 'lake', seed: 41, at: 50, geo: THEKKADY },
      { scene: 'lake', seed: 41, shift: 9, at: 50.01, geo: THEKKADY },
      { scene: 'lake', seed: 42, at: 52, geo: THEKKADY },
      { scene: 'tea', seed: 23, dark: true, at: 60, geo: THEKKADY },
      { scene: 'beach', seed: 51, at: 74, geo: VARKALA },
      { scene: 'beach', seed: 51, shift: 11, at: 74.01, geo: VARKALA },
      { scene: 'beach', seed: 52, tilt: 4, at: 76, geo: VARKALA },
      { scene: 'food', seed: 32, portrait: true, at: 78, geo: VARKALA },
      { scene: 'sunset', seed: 61, at: 82, geo: VARKALA },
      { scene: 'sunset', seed: 61, shift: 8, at: 82.01, geo: VARKALA },
      { scene: 'sunset', seed: 61, shift: 16, blur: true, at: 82.02, geo: VARKALA },
      { scene: 'sunset', seed: 62, at: 82.3, geo: VARKALA },
      { scene: 'city', seed: 71, at: 108, geo: KOCHI },
      { scene: 'city', seed: 71, shift: 10, at: 108.01, geo: KOCHI },
      { scene: 'city', seed: 72, at: 109, geo: KOCHI },
      { scene: 'confetti', seed: 81, portrait: true, at: 110, geo: KOCHI },
    ],
  },
  meal: {
    start: new Date(2026, 11, 12, 20, 0),
    shots: [
      { scene: 'room', seed: 101, at: 0, geo: BENGALURU },
      { scene: 'room', seed: 101, shift: 10, at: 0.01, geo: BENGALURU },
      { scene: 'food', seed: 111, at: 0.4, geo: BENGALURU },
      { scene: 'food', seed: 111, shift: 9, at: 0.41, geo: BENGALURU },
      { scene: 'food', seed: 111, shift: 15, blur: true, at: 0.42, geo: BENGALURU },
      { scene: 'food', seed: 112, portrait: true, at: 0.8, geo: BENGALURU },
      { scene: 'food', seed: 113, at: 1.1, geo: BENGALURU },
      { scene: 'crowd', seed: 121, at: 1.4, geo: BENGALURU },
      { scene: 'room', seed: 102, dark: true, at: 1.6, geo: BENGALURU },
      { scene: 'food', seed: 114, portrait: true, at: 1.8, geo: BENGALURU },
      { scene: 'room', seed: 103, tilt: -5, at: 2, geo: BENGALURU },
    ],
  },
  event: {
    start: new Date(2026, 11, 12, 9, 30),
    shots: [
      { scene: 'stage', seed: 201, at: 0, geo: BENGALURU },
      { scene: 'stage', seed: 201, shift: 10, at: 0.01, geo: BENGALURU },
      { scene: 'crowd', seed: 211, at: 1, geo: BENGALURU },
      { scene: 'crowd', seed: 211, shift: 12, blur: true, at: 1.01, geo: BENGALURU },
      { scene: 'food', seed: 221, at: 4, geo: BENGALURU },
      { scene: 'city', seed: 231, at: 14, geo: BENGALURU },
      { scene: 'room', seed: 241, dark: true, at: 16, geo: BENGALURU },
      { scene: 'crowd', seed: 212, at: 26, geo: BENGALURU },
      { scene: 'stage', seed: 202, at: 30, geo: BENGALURU },
      { scene: 'stage', seed: 202, shift: 9, at: 30.01, geo: BENGALURU },
      { scene: 'crowd', seed: 213, at: 31, geo: BENGALURU },
      { scene: 'confetti', seed: 251, portrait: true, at: 32, geo: BENGALURU },
      { scene: 'confetti', seed: 251, shift: 10, portrait: true, at: 32.01, geo: BENGALURU },
    ],
  },
}

export async function makeSample(id: SampleId, onProgress: (done: number, total: number) => void): Promise<Photo[]> {
  const set = SETS[id]
  const photos: Photo[] = []
  onProgress(0, set.shots.length)
  for (let i = 0; i < set.shots.length; i++) {
    const s = set.shots[i]
    const takenAt = set.start.getTime() + s.at * 3600 * 1000
    photos.push(await photoFromBlob(await shoot(s), `sample-${id}-${i + 1}.jpg`, takenAt, { takenAt, geo: s.geo }))
    onProgress(i + 1, set.shots.length)
  }
  return photos
}
