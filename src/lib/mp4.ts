// Encodes the reel straight to an Instagram-ready MP4 (H.264 video, AAC audio)
// with WebCodecs, frame by frame, faster than real time. Everything runs on the
// device: the muxer and the fallback AAC encoder are bundled with the app and
// only loaded when a reel is made.

export const REEL_W = 1080
export const REEL_H = 1920
export const REEL_FPS = 30
const VIDEO_BITRATE = 8_000_000
const AUDIO_BITRATE = 160_000

/** True when this browser can encode an H.264 reel at full size on the device. */
export async function canEncodeMp4(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return false
  try {
    const { canEncodeVideo } = await import('mediabunny')
    return await canEncodeVideo('avc', { width: REEL_W, height: REEL_H, bitrate: VIDEO_BITRATE })
  } catch {
    return false
  }
}

/**
 * Draws every frame with `draw(t)` onto `canvas` and encodes it, then adds
 * `audio` (already as long as the reel) as AAC. Uses the browser's own AAC
 * encoder where there is one (Chrome, Safari on Mac and iOS) and a bundled
 * one where there is not (Firefox, Chrome on Linux).
 */
export async function encodeMp4(
  canvas: HTMLCanvasElement,
  totalMs: number,
  draw: (t: number) => void | Promise<void>,
  audio: AudioBuffer | null,
  onProgress: (p: number) => void,
): Promise<Blob> {
  const mb = await import('mediabunny')
  const target = new mb.BufferTarget()
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const video = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: VIDEO_BITRATE, keyFrameInterval: 2 })
  output.addVideoTrack(video, { frameRate: REEL_FPS })
  let sound: InstanceType<typeof mb.AudioBufferSource> | null = null
  if (audio) {
    const opts = { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate, bitrate: AUDIO_BITRATE }
    if (!(await mb.canEncodeAudio('aac', opts))) {
      const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
      registerAacEncoder()
    }
    sound = new mb.AudioBufferSource({ codec: 'aac', bitrate: AUDIO_BITRATE })
    output.addAudioTrack(sound)
  }
  await output.start()
  try {
    if (sound && audio) {
      await sound.add(audio)
      sound.close()
    }
    const frames = Math.ceil((totalMs / 1000) * REEL_FPS)
    for (let f = 0; f < frames; f++) {
      await draw((f * 1000) / REEL_FPS)
      await video.add(f / REEL_FPS, 1 / REEL_FPS)
      if (f % 10 === 9) {
        onProgress((f + 1) / frames)
        // let the progress paint
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    video.close()
    await output.finalize()
  } catch (e) {
    await output.cancel().catch(() => {})
    throw e
  }
  onProgress(1)
  return new Blob([target.buffer!], { type: 'video/mp4' })
}
