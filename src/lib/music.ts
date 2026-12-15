import type { Kind } from '../types'
import { LIBRARY, creditLine } from './library'

/**
 * Music for reels, written in code and rendered on the device.
 *
 * Every track here is composed by this app (chords, patterns and sounds are
 * plain numbers below), so there is no third-party licence to honour and
 * nothing is downloaded. All tracks run at 120 BPM: one beat is 500 ms, a bar
 * is 2 s, which is exactly one reel shot, so every cut lands on a downbeat.
 */

export const BPM = 120
const BEAT = 60 / BPM
const BAR = BEAT * 4
const SR = 44100

export type TrackId = 'sunny' | 'mellow' | 'drive' | 'glow' | 'mela' | 'dhol'
export interface Track {
  id: TrackId
  name: string
  /** what it feels like, for the picker */
  line: string
}

export const TRACKS: Track[] = [
  { id: 'sunny', name: 'Sunny', line: 'Bright and bouncy' },
  { id: 'mellow', name: 'Mellow', line: 'Laid-back keys' },
  { id: 'drive', name: 'Drive', line: 'Pulsing, after dark' },
  { id: 'glow', name: 'Glow', line: 'Soft and calm, no drums' },
  { id: 'mela', name: 'Mela', line: 'Folk drums, drone and a raga tune' },
  { id: 'dhol', name: 'Dhol Night', line: 'Filmi dance beat with dhol' },
]

/** What the reel plays: nothing, a built-in track, or a file the user picked. */
export type MusicChoice =
  | { kind: 'none' }
  | { kind: 'track'; id: TrackId }
  | { kind: 'library'; id: string }
  | { kind: 'file'; name: string; file: Blob }

/** A first pick that fits the set. The user can change it. */
export function suggestTrack(kind: Kind | null): TrackId {
  if (kind === 'meal') return 'mellow'
  if (kind === 'party' || kind === 'event') return 'drive'
  if (kind === 'everyday') return 'glow'
  return 'sunny'
}

export function musicLabel(m: MusicChoice): string {
  if (m.kind === 'none') return 'no music'
  if (m.kind === 'file') return m.name
  if (m.kind === 'library') return LIBRARY.find((t) => t.id === m.id)?.title ?? 'music'
  return TRACKS.find((t) => t.id === m.id)?.name ?? 'music'
}

// ---------------------------------------------------------------- synthesis

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12)

/** A seeded random, so a track sounds the same every time it renders. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

interface Kit {
  ctx: OfflineAudioContext
  out: AudioNode
  wet: AudioNode
  noise: AudioBuffer
}

function makeKit(ctx: OfflineAudioContext, master: AudioNode): Kit {
  const rand = rng(7)
  const noise = ctx.createBuffer(1, SR, SR)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1
  // a small room: decaying noise as the impulse response
  const ir = ctx.createBuffer(2, Math.floor(SR * 2.2), SR)
  for (let c = 0; c < 2; c++) {
    const ch = ir.getChannelData(c)
    for (let i = 0; i < ch.length; i++) ch[i] = (rand() * 2 - 1) * Math.pow(1 - i / ch.length, 3.2)
  }
  const verb = ctx.createConvolver()
  verb.buffer = ir
  const wet = ctx.createGain()
  wet.gain.value = 0.28
  wet.connect(verb).connect(master)
  return { ctx, out: master, wet, noise }
}

interface Voice {
  type: OscillatorType
  gain: number
  attack: number
  release: number
  cutoff?: number
  /** filter cutoff at the start of the note, swept down to `cutoff` */
  cutoffFrom?: number
  detune?: number
  send?: number
  /** slide into the note from this many semitones away, as a sung or bowed note does */
  bend?: number
}

function tone(k: Kit, note: number, t: number, dur: number, v: Voice) {
  const { ctx } = k
  const env = ctx.createGain()
  env.gain.setValueAtTime(0, t)
  env.gain.linearRampToValueAtTime(v.gain, t + v.attack)
  env.gain.setValueAtTime(v.gain, t + Math.max(v.attack, dur))
  env.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(v.attack, dur) + v.release)
  let head: AudioNode = env
  if (v.cutoff) {
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.Q.value = 2
    f.frequency.setValueAtTime(v.cutoffFrom ?? v.cutoff, t)
    if (v.cutoffFrom) f.frequency.exponentialRampToValueAtTime(v.cutoff, t + Math.max(0.05, dur))
    f.connect(env)
    head = f
  }
  const end = t + Math.max(v.attack, dur) + v.release + 0.05
  for (const det of v.detune ? [-v.detune, v.detune] : [0]) {
    const o = ctx.createOscillator()
    o.type = v.type
    if (v.bend) {
      o.frequency.setValueAtTime(midi(note + v.bend), t)
      o.frequency.exponentialRampToValueAtTime(midi(note), t + Math.min(0.12, dur * 0.6))
    } else o.frequency.value = midi(note)
    o.detune.value = det
    o.connect(head)
    o.start(t)
    o.stop(end)
  }
  env.connect(k.out)
  if (v.send) {
    const s = ctx.createGain()
    s.gain.value = v.send
    env.connect(s).connect(k.wet)
  }
}

function kick(k: Kit, t: number, gain = 0.9) {
  const { ctx } = k
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.frequency.setValueAtTime(140, t)
  o.frequency.exponentialRampToValueAtTime(42, t + 0.12)
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35)
  o.connect(g).connect(k.out)
  o.start(t)
  o.stop(t + 0.4)
}

function noiseHit(k: Kit, t: number, type: BiquadFilterType, freq: number, len: number, gain: number, send = 0) {
  const { ctx } = k
  const src = ctx.createBufferSource()
  src.buffer = k.noise
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  src.connect(f).connect(g).connect(k.out)
  if (send) {
    const s = ctx.createGain()
    s.gain.value = send
    g.connect(s).connect(k.wet)
  }
  src.start(t, (t * 0.37) % 0.5)
  src.stop(t + len + 0.02)
}

const hat = (k: Kit, t: number, gain = 0.12) => noiseHit(k, t, 'highpass', 7500, 0.05, gain)
const clap = (k: Kit, t: number, gain = 0.35) => noiseHit(k, t, 'bandpass', 1600, 0.18, gain, 0.4)

/** Chords as MIDI notes, one per bar, looping. */
type Prog = number[][]

function sunny(k: Kit, bars: number) {
  // C  G  Am  F
  const prog: Prog = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]]
  const pluck: Voice = { type: 'sawtooth', gain: 0.07, attack: 0.005, release: 0.18, cutoff: 900, cutoffFrom: 4200, send: 0.35 }
  const bass: Voice = { type: 'triangle', gain: 0.32, attack: 0.01, release: 0.08 }
  const arp = [0, 1, 2, 1, 0, 2, 1, 2]
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR
    const ch = prog[b % prog.length]
    arp.forEach((n, i) => tone(k, ch[n] + 12, t0 + i * (BEAT / 2), 0.08, pluck))
    for (let i = 0; i < 4; i++) {
      kick(k, t0 + i * BEAT, 0.7)
      hat(k, t0 + i * BEAT + BEAT / 2)
      tone(k, ch[0] - 24, t0 + i * BEAT + BEAT / 2, BEAT / 2 - 0.06, bass)
    }
    clap(k, t0 + BEAT, 0.28)
    clap(k, t0 + 3 * BEAT, 0.28)
  }
}

function mellow(k: Kit, bars: number) {
  // Fmaj7  Em7  Dm7  Cmaj7
  const prog: Prog = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]]
  const keys: Voice = { type: 'triangle', gain: 0.07, attack: 0.02, release: 0.9, cutoff: 1800, send: 0.5 }
  const bell: Voice = { type: 'sine', gain: 0.05, attack: 0.005, release: 0.7, send: 0.6 }
  const bass: Voice = { type: 'sine', gain: 0.36, attack: 0.02, release: 0.2 }
  const rand = rng(11)
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR
    const ch = prog[b % prog.length]
    ch.forEach((n, i) => tone(k, n, t0 + i * 0.025, BEAT * 1.4, keys))
    ch.forEach((n, i) => tone(k, n, t0 + 2.5 * BEAT + i * 0.02, BEAT * 0.8, keys))
    tone(k, ch[0] - 12, t0, BEAT * 1.6, bass)
    tone(k, ch[0] - 12, t0 + 2.5 * BEAT, BEAT * 1.2, bass)
    if (b % 2 === 1) tone(k, ch[1 + Math.floor(rand() * 3)] + 24, t0 + 3 * BEAT, 0.2, bell)
    kick(k, t0, 0.6)
    kick(k, t0 + 1.75 * BEAT, 0.45)
    clap(k, t0 + 2 * BEAT, 0.22)
    // a lazy swing on the hats
    for (let i = 0; i < 8; i++) hat(k, t0 + i * (BEAT / 2) + (i % 2 ? 0.06 : 0), i % 2 ? 0.05 : 0.08)
  }
}

function drive(k: Kit, bars: number) {
  // Am  F  C  G
  const prog: Prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
  const bass: Voice = { type: 'sawtooth', gain: 0.12, attack: 0.004, release: 0.05, cutoff: 500, cutoffFrom: 1600, detune: 7 }
  const stab: Voice = { type: 'square', gain: 0.035, attack: 0.005, release: 0.25, cutoff: 2600, send: 0.45, detune: 9 }
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR
    const ch = prog[b % prog.length]
    for (let i = 0; i < 16; i++) {
      // the bass ducks on each kick, for the pump
      const onKick = i % 4 === 0
      tone(k, ch[0] - 24, t0 + i * (BEAT / 4) + (onKick ? 0.03 : 0), BEAT / 4 - 0.05, { ...bass, gain: onKick ? 0.05 : bass.gain })
      hat(k, t0 + i * (BEAT / 4), i % 2 ? 0.05 : 0.1)
    }
    for (let i = 0; i < 4; i++) kick(k, t0 + i * BEAT, 0.85)
    clap(k, t0 + BEAT)
    clap(k, t0 + 3 * BEAT)
    ch.forEach((n) => tone(k, n + 12, t0 + 1.5 * BEAT, 0.1, stab))
    ch.forEach((n) => tone(k, n + 12, t0 + 3.5 * BEAT, 0.1, stab))
  }
}

function glow(k: Kit, bars: number) {
  // Cmaj9  Am9  Fmaj9  G6
  const prog: Prog = [[48, 55, 59, 62, 64], [45, 52, 55, 59, 60], [41, 48, 52, 55, 57], [43, 50, 52, 55, 59]]
  const pad: Voice = { type: 'sawtooth', gain: 0.03, attack: 0.9, release: 1.4, cutoff: 900, detune: 10, send: 0.7 }
  const bell: Voice = { type: 'sine', gain: 0.06, attack: 0.004, release: 1.2, send: 0.8 }
  const motif = [4, 3, 2, 3]
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR
    const ch = prog[b % prog.length]
    ch.forEach((n) => tone(k, n, t0, BAR - 0.6, pad))
    tone(k, ch[motif[b % motif.length]] + 12, t0 + BEAT, 0.2, bell)
    tone(k, ch[motif[(b + 1) % motif.length]] + 12, t0 + 2.5 * BEAT, 0.2, bell)
  }
}

/** A pitched hand-drum stroke: the dholak's bass head (low) or its treble head (high). */
function drum(k: Kit, t: number, from: number, to: number, len: number, gain: number) {
  const { ctx } = k
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.frequency.setValueAtTime(from, t)
  o.frequency.exponentialRampToValueAtTime(to, t + len * 0.6)
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  o.connect(g).connect(k.out)
  o.start(t)
  o.stop(t + len + 0.02)
}

const dha = (k: Kit, t: number, gain = 0.7) => drum(k, t, 150, 72, 0.32, gain)
const na = (k: Kit, t: number, gain = 0.22) => {
  drum(k, t, 640, 560, 0.1, gain)
  noiseHit(k, t, 'bandpass', 3200, 0.035, gain * 0.5)
}
/** small hand cymbals, ringing on the beat */
const manjira = (k: Kit, t: number, gain = 0.025) => {
  tone(k, 100, t, 0.02, { type: 'sine', gain, attack: 0.002, release: 0.35, send: 0.4 })
  tone(k, 105.5, t, 0.02, { type: 'sine', gain: gain * 0.7, attack: 0.002, release: 0.3 })
}

/**
 * A village-fair folk groove: a drone on Sa and Pa, the dholak in an
 * eight-beat keherwa, manjira on the beat, and a sliding tune in raag Kafi
 * (C D Eb F G A Bb). Composed here, so no licence.
 */
function mela(k: Kit, bars: number) {
  const drone: Voice = { type: 'sawtooth', gain: 0.03, attack: 0.4, release: 1, cutoff: 650, detune: 5, send: 0.5 }
  const lead: Voice = { type: 'sawtooth', gain: 0.055, attack: 0.015, release: 0.22, cutoff: 1900, cutoffFrom: 3800, send: 0.35, bend: -1 }
  // [note, beats]; four bars of tune, then the same an octave up
  const tune: Array<[number, number]> = [
    [67, 1], [69, 0.5], [70, 0.5], [69, 1], [67, 1],
    [65, 0.5], [67, 0.5], [63, 1], [62, 1], [60, 1],
    [60, 0.5], [62, 0.5], [63, 0.5], [65, 0.5], [67, 1], [70, 0.5], [69, 0.5],
    [67, 2], [65, 0.5], [63, 0.5], [62, 1],
  ]
  // dha ge na ti | na ka dhi na, as low or high strokes on eighth notes
  const keherwa: Array<'low' | 'soft' | 'high' | 'both'> = ['low', 'soft', 'high', 'high', 'high', 'high', 'both', 'high']
  for (let b = 0; b < bars; b += 2) tone(k, 36, b * BAR, 2 * BAR - 0.4, drone), tone(k, 43, b * BAR, 2 * BAR - 0.4, drone), tone(k, 48, b * BAR + 0.05, 2 * BAR - 0.4, drone)
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR
    keherwa.forEach((s, i) => {
      const t = t0 + i * (BEAT / 2)
      if (s === 'low' || s === 'both') dha(k, t)
      if (s === 'soft') dha(k, t, 0.3)
      if (s === 'high' || s === 'both') na(k, t, i % 2 ? 0.16 : 0.24)
    })
    for (let i = 0; i < 4; i++) manjira(k, t0 + i * BEAT, i % 2 ? 0.018 : 0.03)
  }
  // the tune starts after one bar of groove
  let t = BAR
  let pass = 0
  while (t < bars * BAR) {
    for (const [n, beats] of tune) {
      if (t >= bars * BAR) break
      tone(k, n + (pass % 2 ? 12 : 0), t, beats * BEAT * 0.85, lead)
      t += beats * BEAT
    }
    pass++
  }
}

/** The dhol's two sides: the deep dagga and the sharp tilli. */
const dagga = (k: Kit, t: number, gain = 0.75) => {
  drum(k, t, 120, 52, 0.38, gain)
  noiseHit(k, t, 'lowpass', 400, 0.08, gain * 0.4)
}
const tilli = (k: Kit, t: number, gain = 0.2) => {
  drum(k, t, 880, 760, 0.06, gain * 0.6)
  noiseHit(k, t, 'bandpass', 2600, 0.05, gain)
}

/**
 * A glitzy filmi dance track: a four-on-the-floor kick under a bhangra dhol
 * pattern, claps, a pumping synth bass, chord stabs, and a tumbi-style hook in
 * C harmonic minor. Composed here, so no licence.
 */
function dhol(k: Kit, bars: number) {
  // Cm  Ab  Bb  G
  const prog: Prog = [[60, 63, 67], [56, 60, 63], [58, 62, 65], [55, 59, 62]]
  const bass: Voice = { type: 'sawtooth', gain: 0.11, attack: 0.004, release: 0.06, cutoff: 520, cutoffFrom: 1500, detune: 6 }
  const stab: Voice = { type: 'sawtooth', gain: 0.03, attack: 0.005, release: 0.2, cutoff: 2800, send: 0.4, detune: 10 }
  const tumbi: Voice = { type: 'square', gain: 0.045, attack: 0.003, release: 0.12, cutoff: 3200, cutoffFrom: 7000, send: 0.25, bend: -1 }
  // eighth notes, 0 rests; two bars of call, two of answer
  const hook = [
    [67, 67, 68, 67, 65, 63, 62, 63],
    [65, 65, 67, 65, 63, 62, 60, 62],
    [67, 68, 71, 72, 71, 68, 67, 65],
    [67, 0, 0, 63, 62, 0, 60, 0],
  ]
  // bhangra chaal on sixteenths: dagga on the dotted pulse, tilli between
  const daggaAt = [0, 3, 8, 11]
  const tilliAt = [2, 6, 10, 12, 14, 15]
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR
    const ch = prog[b % prog.length]
    const s16 = BEAT / 4
    for (let i = 0; i < 4; i++) kick(k, t0 + i * BEAT, 0.75)
    clap(k, t0 + BEAT, 0.3)
    clap(k, t0 + 3 * BEAT, 0.3)
    daggaAt.forEach((i) => dagga(k, t0 + i * s16))
    tilliAt.forEach((i) => tilli(k, t0 + i * s16, i % 2 ? 0.13 : 0.2))
    for (let i = 0; i < 8; i++) {
      // the bass sits on the off-beats, ducking under the kick
      if (i % 2) tone(k, ch[0] - 24, t0 + i * (BEAT / 2), BEAT / 2 - 0.05, bass)
      hat(k, t0 + i * (BEAT / 2) + BEAT / 4, 0.06)
    }
    ch.forEach((n) => tone(k, n, t0 + 1.5 * BEAT, 0.12, stab))
    ch.forEach((n) => tone(k, n, t0 + 3.5 * BEAT, 0.12, stab))
    // the hook joins after one bar of beat
    if (b >= 1) hook[(b - 1) % hook.length].forEach((n, i) => n && tone(k, n + 12, t0 + i * (BEAT / 2), BEAT / 2 - 0.08, tumbi))
  }
}

const SCORES: Record<TrackId, (k: Kit, bars: number) => void> = { sunny, mellow, drive, glow, mela, dhol }

/** A fade in and out shaped for the reel, so it ends with the last shot. */
function fades(g: GainNode, seconds: number, fadeIn: number) {
  const out = Math.min(1.6, seconds / 4)
  g.gain.setValueAtTime(fadeIn ? 0 : 1, 0)
  if (fadeIn) g.gain.linearRampToValueAtTime(1, fadeIn)
  g.gain.setValueAtTime(1, Math.max(fadeIn, seconds - out))
  g.gain.linearRampToValueAtTime(0, seconds)
}

const rendered = new Map<string, Promise<AudioBuffer>>()
const fileRenders = new WeakMap<Blob, Map<number, Promise<AudioBuffer>>>()

/** Renders a built-in track to exactly `ms` long, faded out at the end. */
export function renderTrack(id: TrackId, ms: number): Promise<AudioBuffer> {
  const key = `${id}:${ms}`
  let hit = rendered.get(key)
  if (!hit) {
    const seconds = Math.max(1, ms / 1000)
    const ctx = new OfflineAudioContext(2, Math.ceil(SR * seconds), SR)
    const master = ctx.createGain()
    fades(master, seconds, 0.02)
    // gentle glue, so the parts sit together and never clip
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 3
    const trim = ctx.createGain()
    trim.gain.value = id === 'glow' ? 1.6 : id === 'mela' ? 1.25 : id === 'dhol' ? 0.7 : 0.85
    master.connect(comp).connect(trim).connect(ctx.destination)
    SCORES[id](makeKit(ctx, master), Math.ceil(seconds / BAR) + 1)
    hit = ctx.startRendering()
    rendered.set(key, hit)
    hit.catch(() => rendered.delete(key))
  }
  return hit
}

/** The user's own file, cut to `ms` and faded out. Decoding happens on the device. */
export async function renderFile(file: Blob, ms: number): Promise<AudioBuffer> {
  let byMs = fileRenders.get(file)
  if (!byMs) fileRenders.set(file, (byMs = new Map()))
  const cache = byMs
  let hit = cache.get(ms)
  if (!hit) {
    hit = (async () => {
      const bytes = await file.arrayBuffer()
      const seconds = Math.max(1, ms / 1000)
      const ctx = new OfflineAudioContext(2, Math.ceil(SR * seconds), SR)
      const buf = await ctx.decodeAudioData(bytes)
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = buf.duration < seconds
      const g = ctx.createGain()
      fades(g, seconds, 0)
      src.connect(g).connect(ctx.destination)
      src.start(0)
      return ctx.startRendering()
    })()
    cache.set(ms, hit)
    hit.catch(() => cache.delete(ms))
  }
  return hit
}

/** Same choice, same sound: a key for caches and effects. */
export function musicKey(m: MusicChoice): string {
  if (m.kind === 'none') return 'none'
  if (m.kind === 'file') return 'file:' + m.name + ':' + m.file.size
  return m.kind + ':' + m.id
}

/** The credit the music's licence asks for, if any. */
export function musicCredit(m: MusicChoice): string {
  if (m.kind !== 'library') return ''
  const t = LIBRARY.find((x) => x.id === m.id)
  return t ? creditLine(t) : ''
}

/**
 * The audio for a reel or story of `ms`, or null for no music. A library
 * track's file is fetched by the caller (`loadLibrary`), since this folder
 * makes no requests of its own.
 */
export async function reelAudio(m: MusicChoice, ms: number, loadLibrary?: (id: string) => Promise<Blob>): Promise<AudioBuffer | null> {
  if (m.kind === 'none') return null
  if (m.kind === 'track') return renderTrack(m.id, ms)
  if (m.kind === 'file') return renderFile(m.file, ms)
  if (!loadLibrary) return null
  return renderFile(await loadLibrary(m.id), ms)
}

/** `ms` of `buffer` from `fromMs`, with short fades, for one story frame. */
export function sliceAudio(buffer: AudioBuffer, fromMs: number, ms: number): AudioBuffer {
  const sr = buffer.sampleRate
  const start = Math.min(buffer.length, Math.round((fromMs / 1000) * sr))
  const length = Math.max(1, Math.round((ms / 1000) * sr))
  const out = new AudioBuffer({ length, sampleRate: sr, numberOfChannels: buffer.numberOfChannels })
  const fade = Math.round(0.04 * sr)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c).subarray(start, start + length)
    const dst = out.getChannelData(c)
    dst.set(src)
    for (let i = 0; i < fade && i < length; i++) {
      dst[i] *= i / fade
      dst[length - 1 - i] *= i / fade
    }
  }
  return out
}
