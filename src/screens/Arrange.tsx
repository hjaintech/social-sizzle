import { useEffect, useMemo, useRef, useState } from 'react'
import type { Format, Moment, Photo } from '../types'
import { drawFramed, drawOverlay, drawReel, loadImage, loadPieces, stopClips } from '../lib/render'
import { frame } from '../lib/frame'
import { layoutCollage, layoutPost, postPicks } from '../lib/collage'
import { clock } from '../lib/story'
import { groupKey, reelShots, shotLayout, timeline } from '../lib/reel'
import { musicKey, type MusicChoice } from '../lib/music'
import { rankMusic, type MusicOption } from '../lib/musicPick'
import { audioFor } from '../musicFiles'
import { AiWait, ClipMark, CollageView, Cta, Framed, Seg, Shell, Thumb } from '../ui'
import type { Edit } from '../App'

const STORY_FRAME_MS = 5000

const LABEL: Record<Format, string> = { reel: 'reel', story: 'story', carousel: 'seamless carousel', post: 'post' }

/** Screen 5. One component, four bodies: the layout each format needs before it is finished. */
export default function Arrange(props: {
  format: Format
  edit: Edit
  title: string
  frames: Array<{ photoId: string; sticker: string; label: string }>
  /** chapter names and stickers are being written from the photos */
  naming?: boolean
  byId: Map<string, Photo>
  heroes: string[]
  moment: Moment
  onEdit: (e: Edit) => void
  onNext: () => void
  onBack: () => void
  onHome: () => void
}) {
  const { format, edit, byId } = props
  const shots = edit.chapters.flatMap((c) => c.photoIds)
  const reel = useMemo(() => reelShots(edit.chapters, byId, edit.apart), [edit.chapters, edit.apart, byId])
  const tl = useMemo(() => timeline(reel, byId), [reel, byId])
  // the collages on screen, and the ones the user asked to see one at a time
  const collages = useMemo(() => [...reel.filter((s) => s.length > 1), ...edit.apart.map((k) => k.split('+')).filter((ids) => ids.every((id) => byId.has(id)))], [reel, edit.apart, byId])
  const storyMs = props.frames.length * STORY_FRAME_MS
  const mediaMs = format === 'reel' ? tl.total : storyMs
  const options = useMemo(() => rankMusic(props.moment, shots.map((id) => byId.get(id)!).filter(Boolean)), [props.moment, shots.join('|'), byId])
  const [sound, setSound] = useState(false)
  // start preparing the music now, so the preview and the export do not wait for it
  useEffect(() => {
    if (format === 'reel' || format === 'story') void audioFor(edit.music, mediaMs).catch(() => null)
  }, [format, edit.music, mediaMs])
  const pickMusic = (music: MusicChoice) => {
    props.onEdit({ ...edit, music })
    setSound(music.kind !== 'none')
  }
  const picker = <MusicPicker value={edit.music} options={options} onPick={pickMusic} playing={sound} />
  const reelPaint = useMemo(
    () =>
      loadPieces(
        reel.map((s) => {
          return shotLayout(s, byId).map((t) => ({ url: byId.get(t.id)!.url, framing: t.framing, rect: t.rect, clip: byId.get(t.id)!.clip }))
        }),
      ).then((pieces): Painter => {
        const paint: Painter = (ctx, t, w, h, playing) => drawReel(ctx, pieces, tl, t, w, h, props.title, [], playing)
        paint.stop = () => stopClips(pieces)
        return paint
      }),
    [reel, tl, byId, props.title],
  )
  const storyPaint = useMemo(
    () =>
      Promise.all(props.frames.map((f) => loadImage(byId.get(f.photoId)!.url))).then((imgs): Painter => (ctx, t, w, h) => {
        const i = Math.min(imgs.length - 1, Math.floor(t / STORY_FRAME_MS))
        const f = props.frames[i]
        drawFramed(ctx, imgs[i], frame(byId.get(f.photoId)!, 9 / 16, { allowFit: true }), 0, 0, w, h)
        drawOverlay(ctx, w, h, i === 0 ? { title: props.title } : { sticker: f.sticker })
      }),
    [props.frames, byId, props.title],
  )
  const startOf = (id: string) => tl.starts[reel.findIndex((s) => s.includes(id))] ?? 0
  const collage = useMemo(() => layoutCollage(edit.slides.map((id) => byId.get(id)!), edit.square ? 1080 : 1350), [edit.slides, edit.square, byId])
  const post = useMemo(() => layoutPost(postPicks(edit.slides, (id) => !!byId.get(id)?.clip).map((id) => byId.get(id)!)), [edit.slides, byId])

  function moveChapter(index: number, delta: number) {
    const next = [...edit.chapters]
    const j = index + delta
    if (j < 0 || j >= next.length) return
    ;[next[index], next[j]] = [next[j], next[index]]
    props.onEdit({ ...edit, chapters: next })
  }

  const chapters = (
    <section className="card">
      <div className="row between">
        <h2>
          {edit.chapters.length} chapter{edit.chapters.length > 1 ? 's' : ''} · {format === 'reel' ? reel.length : shots.length} shot{(format === 'reel' ? reel.length : shots.length) > 1 ? 's' : ''}
        </h2>
        <span className="small">Arrows reorder</span>
      </div>
      <div>
        {edit.chapters.map((c, i) => (
          <div className="chapter" key={c.id}>
            <span className="num" style={{ background: ['var(--pink)', 'var(--lime)', 'var(--sky)', 'var(--butter)', 'var(--lilac)', 'var(--tangerine)'][i % 6], width: 26, height: 26, fontSize: 12 }}>
              {i + 1}
            </span>
            <span className="grow stack" style={{ gap: 0 }}>
              <b>{c.title}</b>
              <span className="small" style={{ fontSize: 12 }}>
                {clock(format === 'reel' ? startOf(c.photoIds[0]) : shots.indexOf(c.photoIds[0]) * 2000)} · {c.photoIds.length} {format === 'reel' ? 'photo' : 'shot'}{c.photoIds.length > 1 ? 's' : ''}
              </span>
            </span>
            <span className="shots">
              {c.photoIds.slice(0, 4).map((id) => (
                <span className="shot" key={id}>
                  <img src={byId.get(id)?.thumb} alt="" />
                </span>
              ))}
            </span>
            <span className="mover">
              <button onClick={() => moveChapter(i, -1)} disabled={i === 0} aria-label={`Move ${c.title} earlier`}>
                ▲
              </button>
              <button onClick={() => moveChapter(i, 1)} disabled={i === edit.chapters.length - 1} aria-label={`Move ${c.title} later`}>
                ▼
              </button>
            </span>
          </div>
        ))}
      </div>
    </section>
  )

  let heading = <></>
  let sub = ''
  let body = <></>
  let cta = 'Write my caption'
  let note = ''

  if (format === 'reel') {
    heading = (
      <>
        In <em>story</em> order.
      </>
    )
    const clips = reel.filter((r) => byId.get(r[0])?.clip).length
    sub = `Strongest shot opens, then the story in order, cut on the beat. Photos next to each other share the screen.${clips ? (clips > 1 ? ` Each of your ${clips} videos plays its best few seconds.` : ' Your video plays its best few seconds.') : ''}`
    note = `${reel.length} shots · ${clock(tl.total)} · 9:16 reel`
    body = (
      <>
        <MotionPreview total={tl.total} paint={reelPaint} paintKey={reel.map((r) => r.join('+')).join('|') + props.title} music={edit.music} sound={sound} onSound={setSound} label="Reel preview" />
        {picker}
        {collages.length > 0 && (
          <section className="card">
            <h2>Collages</h2>
            <p className="small">Photos next to each other in the story share the screen, so none sits small. Not right for one? Show it one photo at a time.</p>
            {collages.map((ids) => {
              const key = groupKey(ids)
              const off = edit.apart.includes(key)
              return (
                <div className="row between" key={key} style={{ gap: 10 }}>
                  <span className="row" style={{ gap: 3, flex: 'none', flexWrap: 'wrap', width: 82 }}>
                    {ids.map((id) => (
                      <img key={id} src={byId.get(id)?.thumb} alt="" style={{ width: 39, height: 39, objectFit: 'cover', borderRadius: 4, opacity: off ? 0.6 : 1 }} />
                    ))}
                  </span>
                  <span className="grow small">{off ? 'Shown one at a time' : `${ids.length} photos together`}</span>
                  <button className="btn" onClick={() => props.onEdit({ ...edit, apart: off ? edit.apart.filter((k) => k !== key) : [...edit.apart, key] })}>
                    {off ? 'Put back together' : 'One at a time'}
                  </button>
                </div>
              )
            })}
          </section>
        )}
        {chapters}
      </>
    )
  } else if (format === 'story') {
    heading = (
      <>
        {props.frames.length} story <em>frames</em>.
      </>
    )
    sub = 'One per chapter, each with its sticker. Reorder the chapters to reorder the frames.'
    cta = 'Looks good, finish'
    note = `${props.frames.length} frames · 5 s each · 9:16`
    body = (
      <>
        <MotionPreview
          total={storyMs}
          paint={storyPaint}
          paintKey={props.frames.map((f) => f.photoId + f.sticker).join('|') + props.title}
          music={edit.music}
          sound={sound}
          onSound={setSound}
          label="Story preview"
        />
        {picker}
        <div className="grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          {props.frames.map((f, i) => (
            <figure className={`frame${props.naming ? ' ai-busy' : ''}`} key={f.photoId + i} aria-busy={props.naming}>
              <div className="box">
                {byId.get(f.photoId) && <Framed photo={byId.get(f.photoId)!} aspect={9 / 16} allowFit />}
                {byId.get(f.photoId)?.clip && <ClipMark seconds={byId.get(f.photoId)!.clip!.length} />}
                {(i === 0 ? props.title : f.sticker) && <span className="sticker">{i === 0 ? props.title : f.sticker}</span>}
              </div>
              <figcaption>{f.label}</figcaption>
            </figure>
          ))}
        </div>
        {chapters}
      </>
    )
  } else if (format === 'carousel') {
    heading = (
      <>
        One <em>collage</em>, {collage.slides} slides.
      </>
    )
    sub = 'Your photos laid out as one piece, then cut into slides. Swipe and they carry across. Tap a photo below to take it out.'
    note = `${collage.slides} slides · ${edit.slides.length} photos · ${edit.square ? '1:1 square' : '4:5 portrait'}`
    const previewH = 190
    const slideW = (collage.slideW * previewH) / collage.slideH
    body = (
      <>
        <div className="strip">
          <CollageView collage={collage} byId={byId} title={props.title} height={previewH} cuts />
          <div className="strip-labels">
            {Array.from({ length: collage.slides }, (_, i) => (
              <span key={i} style={{ width: slideW }}>
                {i === 0 ? '1 · cover' : i + 1}
              </span>
            ))}
          </div>
        </div>
        <Seg label="Slide shape" value={edit.square ? 'square' : 'tall'} options={[['tall', '4:5'], ['square', '1:1']]} onChange={(v) => props.onEdit({ ...edit, square: v === 'square' })} />
        <p className="eyebrow">In the collage, cover first</p>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
          {edit.slides.map((id, i) => (
            <Thumb
              key={id}
              photo={byId.get(id)!}
              badge={i === 0 ? 'Cover' : String(i + 1)}
              label={i === 0 ? 'Cover photo' : `Take photo ${i + 1} out`}
              onClick={() => i > 0 && edit.slides.length > 2 && props.onEdit({ ...edit, slides: edit.slides.filter((s) => s !== id) })}
            />
          ))}
        </div>
      </>
    )
  } else {
    heading = (
      <>
        One post, <em>{post.tiles.length}</em> photo{post.tiles.length > 1 ? 's' : ''}.
      </>
    )
    sub = 'Your picks in one collage, strongest first. Each photo is framed around its subject.'
    note = `${post.tiles.length} photo${post.tiles.length > 1 ? 's' : ''} in one image · 4:5 portrait`
    body = (
      <div className="phone" style={{ width: 245, height: 305 }}>
        <CollageView collage={post} byId={byId} title="" height={300} slide={0} />
      </div>
    )
  }

  return (
    <Shell
      step={5}
      label={LABEL[format]}
      onHome={props.onHome}
      onBack={props.onBack}
      footer={
        <>
          <Cta onClick={props.onNext}>{cta}</Cta>
          <p className="note">{note}.</p>
        </>
      }
    >
      <h1>{heading}</h1>
      <p className="sub">{sub}</p>
      {props.naming && (format === 'story' || format === 'reel') && <AiWait>Writing a label and sticker for each photo...</AiWait>}
      {body}
    </Shell>
  )
}

/** Draws the preview at time t. */
type Painter = ((ctx: CanvasRenderingContext2D, t: number, w: number, h: number, playing: boolean) => void) & { stop?: () => void }

/**
 * Pick the music: the ten that fit this set best, your own file, or none.
 * Tapping a track selects it and plays the preview with it.
 */
function MusicPicker(props: { value: MusicChoice; options: MusicOption[]; onPick: (m: MusicChoice) => void; playing: boolean }) {
  const file = useRef<HTMLInputElement>(null)
  const current = musicKey(props.value)
  const credited = props.options.some((o) => o.credit && musicKey(o.choice) === current)
  return (
    <section className="card">
      <div className="row between">
        <h2>Music</h2>
        <span className="small">Tap to hear it</span>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        {props.options.map((o, i) => {
          const on = musicKey(o.choice) === current
          return (
            <button
              key={musicKey(o.choice)}
              className={'chip' + (on ? ' on' : '')}
              style={{ justifyContent: 'flex-start', gap: 10, borderRadius: 14, padding: '6px 12px', textAlign: 'left', width: '100%' }}
              aria-pressed={on}
              onClick={() => props.onPick(o.choice)}
            >
              <span className="small" style={{ width: 18, fontWeight: 800 }}>{on && props.playing ? '▶' : i + 1}</span>
              <span className="stack grow" style={{ gap: 0 }}>
                <span>{o.name}</span>
                <span className="small" style={{ fontWeight: 500, fontSize: 12 }}>{o.line}</span>
              </span>
            </button>
          )
        })}
        <div className="row" style={{ gap: 6 }}>
          <button className={'chip grow' + (props.value.kind === 'file' ? ' on' : '')} style={{ justifyContent: 'center' }} onClick={() => file.current?.click()}>
            {props.value.kind === 'file' ? props.value.name : 'Use my own song'}
          </button>
          <button className={'chip grow' + (props.value.kind === 'none' ? ' on' : '')} style={{ justifyContent: 'center' }} onClick={() => props.onPick({ kind: 'none' })}>
            No music
          </button>
        </div>
      </div>
      <input
        ref={file}
        type="file"
        accept="audio/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) props.onPick({ kind: 'file', name: f.name.replace(/\.[^.]+$/, ''), file: f })
          e.target.value = ''
        }}
      />
      <p className="small">
        {credited
          ? 'By Kevin MacLeod, free to use under Creative Commons. The credit line goes in your caption for you.'
          : props.value.kind === 'file'
            ? 'Use music you have the rights to.'
            : 'Free to post. The music fades out at the end and is saved in the video.'}
      </p>
    </section>
  )
}

/**
 * A looping preview drawn with the same code that exports the file. Sound plays
 * once the user asks for it, by picking a track or with the sound button.
 */
function MotionPreview(props: { total: number; paint: Promise<Painter>; paintKey: string; music: MusicChoice; sound: boolean; onSound: (on: boolean) => void; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [playing, setPlaying] = useState(true)
  const [audioError, setAudioError] = useState('')
  const music = props.music
  const mk = musicKey(music)
  useEffect(() => {
    let raf = 0
    let alive = true
    let ac: AudioContext | null = null
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const total = props.total
    const want = playing && props.sound && music.kind !== 'none'
    setAudioError('')
    const audio = want ? audioFor(music, total).catch(() => (setAudioError('Could not play that music.'), null)) : Promise.resolve(null)
    void Promise.all([props.paint, audio]).then(async ([paint, buffer]) => {
      if (!alive) return
      if (buffer) {
        ac = new AudioContext()
        await ac.resume()
        if (!alive) return void ac.close()
        const src = ac.createBufferSource()
        src.buffer = buffer
        src.loop = true
        src.connect(ac.destination)
        src.start()
      }
      const t0 = performance.now()
      const tick = () => {
        if (!alive) return
        paint(ctx, playing ? (performance.now() - t0) % total : 0, canvas.width, canvas.height, playing)
        if (playing) raf = requestAnimationFrame(tick)
      }
      tick()
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      void ac?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.paintKey, props.total, playing, props.sound, mk])
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 8 }}>
      <div className="phone" style={{ width: 158, height: 280 }}>
        <canvas ref={ref} width={360} height={640} aria-label={props.label} role="img" />
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause preview' : 'Play preview'}
        </button>
        {music.kind !== 'none' && (
          <button className="btn" aria-pressed={props.sound} onClick={() => props.onSound(!props.sound)}>
            {props.sound ? 'Sound off' : 'Sound on'}
          </button>
        )}
      </div>
      {audioError && <div className="error">{audioError}</div>}
    </div>
  )
}
