import { useEffect, useMemo, useRef, useState } from 'react'
import type { Format, Moment, Photo, Voice } from '../types'
import { hashtags, storyWords, usedDetails, writeCaption } from '../lib/caption'
import { download, loadImage, recordReel, reelPlan, renderStill, toJpeg, unlockAudio, type ReelPlan } from '../lib/render'
import { frame, postShape } from '../lib/frame'
import { drawCollage, layoutCollage } from '../lib/collage'
import { clock } from '../lib/story'
import { reelShots, shotFramings, timeline } from '../lib/reel'
import { musicCredit, musicLabel, sliceAudio } from '../lib/music'
import { audioFor } from '../musicFiles'
import { CollageView, Cta, Framed, Seg, Shell } from '../ui'
import type { Edit } from '../App'
import { writeWordsWithAI, type AiWords } from '../ai/captions'
import { aiErrorText } from '../ai/client'

type Out = Array<{ blob: Blob; name: string }>

const STORY_FRAME_MS = 5000

const TINTS = ['var(--sky)', 'var(--butter)', 'var(--pink-soft)', 'var(--lime)']

/** Screen 6. Export the files, and for everything but a story, write the caption. */
export default function Finish(props: {
  format: Format
  edit: Edit
  moment: Moment
  title: string
  frames: Array<{ photoId: string; sticker: string; label: string }>
  byId: Map<string, Photo>
  /** the user's own Anthropic key, '' when none */
  aiKey: string
  onVoice: (v: Voice) => void
  onBack: () => void
  onRestart: () => void
  onHome: () => void
}) {
  const { format, edit, moment, byId } = props
  const shots = edit.chapters.flatMap((c) => c.photoIds)
  const reel = useMemo(() => reelShots(edit.chapters, byId, edit.apart), [edit.chapters, edit.apart, byId])
  const tl = useMemo(() => timeline(reel), [reel])
  const withMusic = edit.music.kind !== 'none'
  const credit = format === 'reel' || format === 'story' ? musicCredit(edit.music) : ''
  const generated = writeCaption(moment, moment.voice)
  // with AI available the words are written by it straight away; the written
  // caption stays as the fallback and one tap away
  const [useAI, setUseAI] = useState(!!props.aiKey)
  const [words, setWords] = useState<AiWords | null>(null)
  const [aiState, setAiState] = useState<{ working: boolean; error: string }>({ working: false, error: '' })
  const [aiRound, setAiRound] = useState(0)
  const [caption, setCaption] = useState(generated)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  // the finished files; sharing them is a second tap, because a phone only
  // opens the share sheet straight from a tap, not after a long export
  const [out, setOut] = useState<Out | null>(null)
  // a WebM reel, from a browser that cannot make MP4: Instagram will not take it
  const [webm, setWebm] = useState(false)
  // how this browser makes the reel; undefined until checked
  const [plan, setPlan] = useState<ReelPlan | undefined>(undefined)
  useEffect(() => {
    if (format !== 'reel') return
    let live = true
    void reelPlan(withMusic).then((p) => live && setPlan(p))
    return () => {
      live = false
    }
  }, [format, withMusic])
  // on a phone the share sheet is the way to Instagram; on a computer saving
  // the files is, and the share sheet is the second choice
  const phone = useMemo(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches, [])
  // a new voice rewrites the caption; typing by hand is kept until then
  useEffect(() => {
    setCaption(words?.caption || generated)
  }, [generated, words])

  const tags = hashtags(moment)
  const storyText = storyWords(moment)

  // story frames between the title frame and the closer carry a line each
  const midFrames = props.frames.slice(1, props.frames.length > 2 ? -1 : undefined)
  // a new voice asks again; a story has no caption, so its voice does not matter
  const voiceKey = format === 'story' ? '' : moment.voice
  useEffect(() => {
    if (!useAI || !props.aiKey) return
    const run = new AbortController()
    setAiState({ working: true, error: '' })
    const linePhotos = format === 'reel' ? reel.slice(1).map((s) => s.map(photo)) : format === 'story' ? midFrames.map((f) => [photo(f.photoId)]) : []
    writeWordsWithAI(moment, moment.voice, { caption: format !== 'story', forCaption: (format === 'carousel' ? edit.slides : shots).map(photo), forLines: linePhotos }, props.aiKey, run.signal).then(
      (w) => {
        if (run.signal.aborted) return
        setAiState({ working: false, error: '' })
        // reel lines line up with the shots; the hook shot carries the title instead
        setWords(format === 'reel' ? { ...w, lines: ['', ...w.lines] } : w)
      },
      (e) => {
        if (run.signal.aborted) return
        setAiState({ working: false, error: aiErrorText(e) })
        if (!words) setUseAI(false)
      },
    )
    return () => run.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useAI, voiceKey, aiRound, props.aiKey])

  /** A frame's sticker: the AI's line when there is one, else the chapter's own. */
  const stickerAt = (i: number) => (i > 0 ? words?.lines[i - 1] : '') || props.frames[i].sticker
  const reelLines = format === 'reel' ? (words?.lines ?? []) : []
  const url = (id: string) => byId.get(id)!.url
  const photo = (id: string) => byId.get(id)!
  const tall = (id: string) => frame(photo(id), 9 / 16, { allowFit: true })
  const collage = useMemo(() => layoutCollage(edit.slides.map((id) => byId.get(id)!), edit.square ? 1080 : 1350), [edit.slides, edit.square, byId])
  const shape = postShape(photo(edit.hero))

  const buildRun = useRef(0)
  async function build(): Promise<Out | null> {
    // before any await: the tap must still count when the audio starts
    const ac = (format === 'reel' || format === 'story') && withMusic ? unlockAudio() : null
    const gen = ++buildRun.current
    setError('')
    setSaved('')
    setBusy(0)
    // keep the screen awake: a locked phone stops the recording
    const lock = await navigator.wakeLock?.request('screen').catch(() => null)
    try {
      let files: Out = []
      if (format === 'reel') {
        const out = await recordReel(
          reel.map((s) => {
            const framings = shotFramings(s, byId)
            return s.map((id, j) => ({ url: url(id), framing: framings[j] }))
          }),
          tl,
          props.title,
          audioFor(edit.music, tl.total),
          setBusy,
          ac,
          reelLines,
        )
        files = [{ blob: out.blob, name: `reel.${out.ext}` }]
        setWebm(!out.instagramReady)
      } else if (format === 'story') {
        // with music, each frame is a 5 second video carrying its part of the song, so the
        // frames play it straight through; without music, plain photos
        const n = props.frames.length
        const song = withMusic ? await audioFor(edit.music, n * STORY_FRAME_MS) : null
        for (let i = 0; i < n; i++) {
          const f = props.frames[i]
          const last = i === n - 1 && n > 2
          const overlay = {
            ...(i === 0 ? { title: storyText.title } : { sticker: last ? storyText.closer : stickerAt(i) }),
            credit: i === n - 1 ? credit : undefined,
          }
          const still = await renderStill(url(f.photoId), tall(f.photoId), 1080, 1920, overlay)
          if (!song) {
            files.push({ blob: still, name: `story-${i + 1}.jpg` })
          } else {
            const stillUrl = URL.createObjectURL(still)
            try {
              const one = { starts: [0], lengths: [STORY_FRAME_MS], total: STORY_FRAME_MS }
              const clip = await recordReel(
                [[{ url: stillUrl, framing: { mode: 'cover', crop: { x: 0, y: 0, w: 1, h: 1 }, kept: 1 }, still: true }]],
                one,
                '',
                Promise.resolve(sliceAudio(song, i * STORY_FRAME_MS, STORY_FRAME_MS)),
                (p) => setBusy((i + p) / n),
                i === 0 ? ac : null,
              )
              files.push({ blob: clip.blob, name: `story-${i + 1}.${clip.ext}` })
              if (!clip.instagramReady) setWebm(true)
            } finally {
              URL.revokeObjectURL(stillUrl)
            }
          }
          setBusy((i + 1) / n)
        }
      } else if (format === 'carousel') {
        // one collage, drawn slide by slide at full size
        const imgs = new Map(await Promise.all(collage.tiles.map(async (t) => [t.id, await loadImage(url(t.id))] as const)))
        await document.fonts?.ready
        for (let i = 0; i < collage.slides; i++) {
          const canvas = document.createElement('canvas')
          canvas.width = collage.slideW
          canvas.height = collage.slideH
          drawCollage(canvas.getContext('2d')!, collage, imgs, { title: props.title, fromX: i * collage.slideW, width: collage.slideW })
          files.push({ blob: await toJpeg(canvas), name: `slide-${i + 1}.jpg` })
          setBusy((i + 1) / collage.slides)
        }
      } else {
        files = [{ blob: await renderStill(url(edit.hero), frame(photo(edit.hero), shape.aspect), shape.w, shape.h), name: 'post.jpg' }]
      }
      // a newer build (new AI words) replaces this one
      if (gen !== buildRun.current) return null
      setOut(files)
      return files
    } catch (e) {
      if (gen === buildRun.current) setError(e instanceof Error ? e.message : 'Export failed.')
      return null
    } finally {
      void lock?.release().catch(() => {})
      if (gen === buildRun.current) setBusy(null)
    }
  }

  // stills take a moment, so they are ready before the first tap; the reel
  // records in real time and waits to be asked
  const started = useRef(false)
  useEffect(() => {
    if (format === 'reel' || started.current) return
    started.current = true
    void build()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // new words on the frames mean new files: stills are made again, a reel waits for a new tap
  const firstWords = useRef(true)
  useEffect(() => {
    if (firstWords.current) {
      firstWords.current = false
      return
    }
    if (format === 'story') void build()
    else if (format === 'reel') {
      buildRun.current++
      setBusy(null)
      setOut(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words])

  const shareable = (files: Out) => {
    try {
      return !!navigator.canShare?.({ files: files.map((f) => new File([f.blob], f.name, { type: f.blob.type })) })
    } catch {
      return false
    }
  }

  function saveToDevice(files: Out) {
    files.forEach((f, i) => setTimeout(() => download(f.blob, f.name), i * 300))
    setSaved(`Saved ${files.length} file${files.length > 1 ? 's' : ''} to your downloads.`)
  }

  /** The main button: make the files if they are not made yet, then share them on a phone or save them on a computer. */
  async function primary() {
    if (busy !== null) return
    if (!out) {
      const files = await build()
      // a phone only opens the share sheet from a fresh tap, so it waits for
      // the next one; a computer saves straight away
      if (files && !(phone && shareable(files))) saveToDevice(files)
      return
    }
    if (phone && shareable(out)) return share(out)
    saveToDevice(out)
  }

  async function share(files: Out) {
    setError('')
    setSaved('')
    // the caption goes to the clipboard on the same tap, ready to paste in Instagram
    const clip =
      format === 'story' || !navigator.clipboard
        ? Promise.resolve(false)
        : navigator.clipboard.writeText(captionText()).then(
            () => true,
            () => false,
          )
    try {
      await navigator.share({ files: files.map((f) => new File([f.blob], f.name, { type: f.blob.type })) })
      const copiedNow = await clip
      if (copiedNow) flashCopied()
      setSaved(
        format === 'story'
          ? 'Sent to the share sheet.'
          : copiedNow
            ? 'Sent to the share sheet. The caption is copied, paste it in Instagram.'
            : 'Sent to the share sheet. Copy the caption below before you post.',
      )
    } catch (e) {
      // closing the share sheet is not an error
      if (e instanceof DOMException && e.name === 'AbortError') return
      // the tap no longer counted (Safari after a long wait): ask for a fresh one
      if (e instanceof DOMException && e.name === 'NotAllowedError') {
        setError('The share sheet did not open. Tap Share again, or save the files instead.')
        return
      }
      saveToDevice(files)
    }
  }

  function captionText() {
    return [caption.trim(), credit, tags.join(' ')].filter(Boolean).join('\n\n')
  }
  function flashCopied() {
    setCopied(true)
    setTimeout(() => setCopied(false), 2200)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(captionText())
      flashCopied()
    } catch {
      setError('Could not reach the clipboard. Select the caption and copy it by hand.')
    }
  }

  const cover = byId.get(format === 'post' ? edit.hero : format === 'carousel' ? edit.slides[0] : format === 'story' ? props.frames[0]?.photoId : shots[0])
  const meta: Record<Format, { heading: string; title: string; desc: string; save: string; w: number; h: number }> = {
    reel: { heading: 'Ready to', title: `Reel · ${clock(tl.total)}`, desc: `${reel.length} shots in ${edit.chapters.length} chapters, ${withMusic ? `with ${musicLabel(edit.music)}` : 'no music'}`, save: 'Save reel', w: 96, h: 170 },
    story: { heading: 'Story,', title: `Story · ${props.frames.length} frames`, desc: `5 s each, stickers on, ${withMusic ? `with ${musicLabel(edit.music)}` : 'no music'}`, save: `Save ${props.frames.length} frames`, w: 96, h: 170 },
    carousel: { heading: 'Carousel,', title: `Seamless carousel · ${collage.slides} slides`, desc: `One collage across the slides, ${edit.square ? '1:1' : '4:5'}, cover carries the title`, save: `Save ${collage.slides} slides`, w: 96, h: edit.square ? 96 : 120 },
    post: { heading: 'Post,', title: `Photo post · ${shape.label}`, desc: 'Your hero shot, in its own shape', save: 'Save photo', w: shape.aspect > 1 ? 120 : 96, h: Math.round((shape.aspect > 1 ? 120 : 96) / shape.aspect) },
  }
  const m = meta[format]
  const noun = m.save.replace(/^Save /, '')
  const canShare = useMemo(() => !!out && shareable(out), [out])
  const cantRecord = format === 'reel' && plan === null
  const shareFirst = phone && canShare
  const mainLabel =
    busy !== null
      ? `${format === 'reel' ? (plan === 'fast' ? 'Making the reel' : 'Recording') : 'Getting it ready'}… ${Math.round(busy * 100)}%`
      : !out
        ? format === 'reel'
          ? 'Make the reel'
          : m.save
        : shareFirst
          ? `Share ${noun}`
          : m.save
  const details = usedDetails(moment)
  const aiProps = {
    hasKey: !!props.aiKey,
    on: !!words,
    working: aiState.working,
    error: aiState.error,
    onWrite: () => (useAI ? setAiRound((r) => r + 1) : setUseAI(true)),
    onOff: () => {
      setUseAI(false)
      setWords(null)
      setAiState({ working: false, error: '' })
    },
  }

  return (
    <Shell
      step={6}
      label={format === 'carousel' ? 'seamless carousel' : format}
      onHome={props.onHome}
      onBack={props.onBack}
      footer={
        <>
          <Cta onClick={() => void primary()} disabled={busy !== null || cantRecord} arrow={false}>
            {mainLabel}
          </Cta>
          <p className="note">
            <button className="link" onClick={props.onRestart}>
              Start a new dump
            </button>
          </p>
        </>
      }
    >
      <h1>
        {m.heading} <em>{format === 'reel' ? 'post' : 'ready'}</em>.
      </h1>

      <section className="row" style={{ gap: 12 }}>
        <div className="phone" style={{ flex: 'none', width: m.w, height: m.h, alignSelf: 'auto' }}>
          {format === 'carousel' ? (
            <CollageView collage={collage} byId={byId} title={props.title} height={m.h - 5} slide={0} />
          ) : (
            cover && <Framed photo={cover} aspect={format === 'post' ? shape.aspect : 9 / 16} allowFit={format !== 'post'} alt={`${format} cover`} />
          )}
          {(format === 'reel' || format === 'story') && <span className="band" style={{ fontSize: 10, padding: 4 }}>{props.title}</span>}
        </div>
        <div className="grow stack" style={{ gap: 8 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 17 }}>{m.title}</div>
            <div className="small">{m.desc}</div>
          </div>
          {out && canShare && (
            <button className="btn" onClick={() => (shareFirst ? saveToDevice(out) : void share(out))}>
              {shareFirst ? 'Save to device' : 'Share'}
            </button>
          )}
          {format === 'reel' && !out && plan !== undefined && (
            <div className="small">
              {cantRecord
                ? 'This browser cannot make video. Open this page in Chrome or Safari.'
                : plan === 'fast'
                  ? `Takes a few seconds${withMusic ? ', sound included' : ''}. Keep this screen open.`
                  : `Records in real time, about ${Math.round(tl.total / 1000)} seconds${withMusic ? ', sound included' : ''}. Keep this screen open.`}
            </div>
          )}
          {format === 'reel' && plan === 'webm' && (
            <div className="small">
              {webm ? 'This file is WebM' : 'This browser can only make WebM video'}, which Instagram does not accept. For an MP4, make the reel in Chrome or Safari.
            </div>
          )}
          {shareFirst && format !== 'story' && <div className="small">Sharing also copies the caption.</div>}
        </div>
      </section>
      {saved && <div className="tag" style={{ alignSelf: 'flex-start', background: 'var(--lime)', borderRadius: 12 }}>{saved}</div>}
      {error && <div className="error">{error}</div>}

      {format === 'story' ? (
        <section className="card">
          <h2>Words on the frames</h2>
          <div>
            <div className="kv">
              <span className="eyebrow">Title frame</span>
              <b>{storyText.title}</b>
            </div>
            <div className="kv">
              <span className="eyebrow">Stickers</span>
              <b>{[...new Set(midFrames.map((_, i) => stickerAt(i + 1)))].join(' · ') || 'None'}</b>
            </div>
            {props.frames.length > 2 && (
              <div className="kv">
                <span className="eyebrow">Closer, question box</span>
                <b>{storyText.closer}</b>
              </div>
            )}
          </div>
          {midFrames.length > 0 && <AiWrite {...aiProps} what="stickers" />}
          <Built details={details} photos={!!words} />
        </section>
      ) : (
        <section className="card">
          <Seg label="Caption voice" value={moment.voice} options={[['warm', 'Warm'], ['short', 'Short'], ['guide', 'Guide']]} onChange={props.onVoice} />
          <textarea className="input" aria-label="Caption" value={caption} onChange={(e) => setCaption(e.target.value)} />
          <AiWrite {...aiProps} what={format === 'reel' ? 'caption and shot lines' : 'caption'} />
          {format === 'reel' && reelLines.some(Boolean) && (
            <div className="kv">
              <span className="eyebrow">Lines on the shots</span>
              <b>{reelLines.filter(Boolean).join(' · ')}</b>
            </div>
          )}
          <button className={`btn${copied ? '' : ' butter'}`} style={copied ? { background: 'var(--lime)' } : undefined} onClick={() => void copy()}>
            {copied ? 'Copied. Paste it in Instagram' : 'Copy caption'}
          </button>
          <Built details={details} photos={!!words} />
          {credit && <div className="small">{credit}</div>}
          <div className="small">{tags.join(' ')}</div>
        </section>
      )}
    </Shell>
  )
}

/** AI writing controls. Without AI in this app, nothing shows. */
function AiWrite(props: { what: string; hasKey: boolean; on: boolean; working: boolean; error: string; onWrite: () => void; onOff: () => void }) {
  if (!props.hasKey) return null
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row wrap" style={{ gap: 6 }}>
        <button className="link" onClick={props.onWrite} disabled={props.working}>
          {props.working ? `Writing a quirky ${props.what}...` : props.on ? 'Write another' : `Write a quirky ${props.what} with AI`}
        </button>
        {props.on && !props.working && (
          <button className="link" onClick={props.onOff}>
            Use the plain one
          </button>
        )}
      </div>
      {props.error && (
        <p className="small" role="status" style={{ margin: 0 }}>
          AI writing did not work: {props.error}
        </p>
      )}
      <p className="small" style={{ margin: 0 }}>
        AI sees small previews of your photos and your details. No locations or full-size photos leave the device.
      </p>
    </div>
  )
}

function Built(props: { details: string[]; photos?: boolean }) {
  return (
    <>
      <p className="eyebrow">{props.photos ? 'Built from the details and the photos' : 'Built from the details'}</p>
      <ul className="tags">
        {props.details.map((d, i) => (
          <li key={d} className="tag" style={{ background: TINTS[i % TINTS.length], fontSize: 12 }}>
            {d}
          </li>
        ))}
      </ul>
    </>
  )
}
