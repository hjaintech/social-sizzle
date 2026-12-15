import { useEffect, useMemo, useState } from 'react'
import type { Format, Moment, Photo, Voice } from '../types'
import { hashtags, storyWords, usedDetails, writeCaption } from '../lib/caption'
import { loadImage, recordReel, reelMime, renderStill, shareOrDownload, toJpeg } from '../lib/render'
import { frame, postShape } from '../lib/frame'
import { drawCollage, layoutCollage } from '../lib/collage'
import { clock } from '../lib/story'
import { reelShots, shotFramings, timeline } from '../lib/reel'
import { musicLabel, reelAudio } from '../lib/music'
import { CollageView, Cta, Framed, Seg, Shell } from '../ui'
import type { Edit } from '../App'

const TINTS = ['var(--sky)', 'var(--butter)', 'var(--pink-soft)', 'var(--lime)']

/** Screen 6. Export the files, and for everything but a story, write the caption. */
export default function Finish(props: {
  format: Format
  edit: Edit
  moment: Moment
  title: string
  frames: Array<{ photoId: string; sticker: string; label: string }>
  byId: Map<string, Photo>
  onVoice: (v: Voice) => void
  onBack: () => void
  onRestart: () => void
  onHome: () => void
}) {
  const { format, edit, moment, byId } = props
  const shots = edit.chapters.flatMap((c) => c.photoIds)
  const reel = useMemo(() => reelShots(edit.chapters, byId, edit.pairWide), [edit.chapters, edit.pairWide, byId])
  const tl = useMemo(() => timeline(reel), [reel])
  const withMusic = edit.music.kind !== 'none'
  const generated = writeCaption(moment, moment.voice)
  const [caption, setCaption] = useState(generated)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  // a new voice rewrites the caption; typing by hand is kept until then
  useEffect(() => {
    setCaption(generated)
  }, [generated])

  const tags = hashtags(moment)
  const words = storyWords(moment)
  const url = (id: string) => byId.get(id)!.url
  const photo = (id: string) => byId.get(id)!
  const tall = (id: string) => frame(photo(id), 9 / 16, { allowFit: true })
  const collage = useMemo(() => layoutCollage(edit.slides.map((id) => byId.get(id)!), edit.square ? 1080 : 1350), [edit.slides, edit.square, byId])
  const shape = postShape(photo(edit.hero))

  async function save() {
    setError('')
    setSaved('')
    setBusy(0)
    try {
      let files: Array<{ blob: Blob; name: string }> = []
      if (format === 'reel') {
        const out = await recordReel(
          reel.map((s) => {
            const framings = shotFramings(s, byId)
            return s.map((id, j) => ({ url: url(id), framing: framings[j] }))
          }),
          tl,
          props.title,
          reelAudio(edit.music, tl.total),
          setBusy,
        )
        files = [{ blob: out.blob, name: `reel.${out.ext}` }]
      } else if (format === 'story') {
        for (let i = 0; i < props.frames.length; i++) {
          const f = props.frames[i]
          const last = i === props.frames.length - 1 && props.frames.length > 2
          const overlay = i === 0 ? { title: words.title } : { sticker: last ? words.closer : f.sticker }
          files.push({ blob: await renderStill(url(f.photoId), tall(f.photoId), 1080, 1920, overlay), name: `story-${i + 1}.jpg` })
          setBusy((i + 1) / props.frames.length)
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
      const how = await shareOrDownload(files, format === 'story' ? undefined : caption)
      setSaved(how === 'shared' ? 'Sent to the share sheet.' : `Saved ${files.length} file${files.length > 1 ? 's' : ''} to your downloads.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.')
    }
    setBusy(null)
  }

  async function copy() {
    const text = `${caption.trim()}\n\n${tags.join(' ')}`.trim()
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    } catch {
      setError('Could not reach the clipboard. Select the caption and copy it by hand.')
    }
  }

  const cover = byId.get(format === 'post' ? edit.hero : format === 'carousel' ? edit.slides[0] : format === 'story' ? props.frames[0]?.photoId : shots[0])
  const meta: Record<Format, { heading: string; title: string; desc: string; save: string; w: number; h: number }> = {
    reel: { heading: 'Ready to', title: `Reel · ${clock(tl.total)}`, desc: `${reel.length} shots in ${edit.chapters.length} chapters, ${withMusic ? `with ${musicLabel(edit.music)}` : 'no music'}`, save: 'Save reel', w: 96, h: 170 },
    story: { heading: 'Story,', title: `Story · ${props.frames.length} frames`, desc: '5 s each, stickers on', save: `Save ${props.frames.length} frames`, w: 96, h: 170 },
    carousel: { heading: 'Carousel,', title: `Seamless carousel · ${collage.slides} slides`, desc: `One collage across the slides, ${edit.square ? '1:1' : '4:5'}, cover carries the title`, save: `Save ${collage.slides} slides`, w: 96, h: edit.square ? 96 : 120 },
    post: { heading: 'Post,', title: `Photo post · ${shape.label}`, desc: 'Your hero shot, in its own shape', save: 'Save photo', w: shape.aspect > 1 ? 120 : 96, h: Math.round((shape.aspect > 1 ? 120 : 96) / shape.aspect) },
  }
  const m = meta[format]
  const saveLabel = busy !== null ? `${format === 'reel' ? 'Recording' : 'Exporting'}… ${Math.round(busy * 100)}%` : m.save
  const details = usedDetails(moment)

  return (
    <Shell
      step={6}
      label={format === 'carousel' ? 'seamless carousel' : format}
      onHome={props.onHome}
      footer={
        <>
          {format === 'story' ? (
            <Cta onClick={() => void save()} disabled={busy !== null} arrow={false}>
              {saveLabel}
            </Cta>
          ) : (
            <Cta onClick={() => void copy()} done={copied} arrow={false}>
              {copied ? 'Copied. Paste it in Instagram' : 'Copy caption'}
            </Cta>
          )}
          <p className="note">
            <button className="link" style={{ minHeight: 0 }} onClick={props.onBack}>
              Back
            </button>
            <button className="link" style={{ minHeight: 0 }} onClick={props.onRestart}>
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
          {format !== 'story' && (
            <button className="btn butter" onClick={() => void save()} disabled={busy !== null || (format === 'reel' && !reelMime(withMusic))}>
              {saveLabel}
            </button>
          )}
          {format === 'reel' && <div className="small">{reelMime(withMusic) ? `Records in real time: about ${Math.round(tl.total / 1000)} seconds${withMusic ? ', sound included' : ''}.` : 'This browser cannot record video.'}</div>}
        </div>
      </section>
      {saved && <div className="tag" style={{ alignSelf: 'flex-start', background: 'var(--lime)' }}>{saved}</div>}
      {error && <div className="error">{error}</div>}

      {format === 'story' ? (
        <section className="card">
          <h2>Words on the frames</h2>
          <div>
            <div className="kv">
              <span className="eyebrow">Title frame</span>
              <b>{words.title}</b>
            </div>
            <div className="kv">
              <span className="eyebrow">Stickers</span>
              <b>{[...new Set(props.frames.slice(1, props.frames.length > 2 ? -1 : undefined).map((f) => f.sticker))].join(' · ') || 'None'}</b>
            </div>
            {props.frames.length > 2 && (
              <div className="kv">
                <span className="eyebrow">Closer, question box</span>
                <b>{words.closer}</b>
              </div>
            )}
          </div>
          <Built details={details} />
        </section>
      ) : (
        <section className="card">
          <Seg label="Caption voice" value={moment.voice} options={[['warm', 'Warm'], ['short', 'Short'], ['guide', 'Guide']]} onChange={props.onVoice} />
          <textarea className="input" aria-label="Caption" value={caption} onChange={(e) => setCaption(e.target.value)} />
          <Built details={details} />
          <div className="small">{tags.join(' ')}</div>
        </section>
      )}
    </Shell>
  )
}

function Built(props: { details: string[] }) {
  return (
    <>
      <p className="eyebrow">Built from the details</p>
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
