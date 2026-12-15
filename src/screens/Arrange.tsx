import { useEffect, useMemo, useRef, useState } from 'react'
import type { Format, Photo } from '../types'
import { drawReel, loadPieces, stopClips, type ReelPiece } from '../lib/render'
import { postShape } from '../lib/frame'
import { layoutCollage } from '../lib/collage'
import { clock } from '../lib/story'
import { isWide, reelShots, shotFramings, timeline, type Shot } from '../lib/reel'
import { TRACKS, reelAudio, type MusicChoice } from '../lib/music'
import { AiWait, ClipMark, CollageView, Cta, Framed, Seg, Shell, Thumb } from '../ui'
import type { Edit } from '../App'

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
  onEdit: (e: Edit) => void
  onNext: () => void
  onBack: () => void
  onHome: () => void
}) {
  const { format, edit, byId } = props
  const shots = edit.chapters.flatMap((c) => c.photoIds)
  const reel = useMemo(() => reelShots(edit.chapters, byId, edit.pairWide), [edit.chapters, edit.pairWide, byId])
  const tl = useMemo(() => timeline(reel, byId), [reel, byId])
  const canPair = useMemo(() => reelShots(edit.chapters, byId, true).some((s) => s.length > 1), [edit.chapters, byId])
  // start rendering the music now, so the preview and the export do not wait for it
  useEffect(() => {
    if (format === 'reel') void reelAudio(edit.music, tl.total).catch(() => null)
  }, [format, edit.music, tl.total])
  const startOf = (id: string) => tl.starts[reel.findIndex((s) => s.includes(id))] ?? 0
  const collage = useMemo(() => layoutCollage(edit.slides.map((id) => byId.get(id)!), edit.square ? 1080 : 1350), [edit.slides, edit.square, byId])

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
    const pairs = reel.filter((r) => r.length > 1).length
    const clips = reel.filter((r) => byId.get(r[0])?.clip).length
    sub = `Strongest shot opens, then the story in order. Each shot holds about 2 seconds and cuts on the beat.${clips ? (clips > 1 ? ` Each of your ${clips} videos plays its best few seconds.` : ' Your video plays its best few seconds.') : ''} Wide shots stay wide.`
    note = `${reel.length} shots · ${clock(tl.total)} · 9:16 reel`
    body = (
      <>
        <ReelPreview shots={reel} byId={byId} title={props.title} music={edit.music} />
        <MusicPicker value={edit.music} onChange={(music) => props.onEdit({ ...edit, music })} />
        {canPair && (
          <section className="card">
            <h2>Wide photos</h2>
            <Seg
              label="Wide photos"
              value={edit.pairWide ? 'split' : 'own'}
              options={[['split', 'Two to a shot'], ['own', 'One per shot']]}
              onChange={(v) => props.onEdit({ ...edit, pairWide: v === 'split' })}
            />
            <p className="small">
              {edit.pairWide
                ? `${pairs} split shot${pairs === 1 ? '' : 's'}: two wide photos stacked, drifting in opposite directions, so each fills half the screen instead of sitting small.`
                : `${shots.filter((id) => isWide(byId.get(id)!)).length} wide photos, each shown whole on its own blurred fill.`}
            </p>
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
        One <em>hero</em> shot.
      </>
    )
    sub = 'Picked for sharpness and color, kept in its own shape. Tap a runner-up to use it instead.'
    const hero = byId.get(edit.hero)
    const shape = hero ? postShape(hero) : null
    note = `1 photo · ${shape?.label ?? '4:5 portrait'}`
    const boxW = shape && shape.aspect > 1 ? 260 : 208
    body = (
      <>
        <div className="phone" style={{ width: boxW, height: Math.round(boxW / (shape?.aspect ?? 0.8)) }}>
          {hero && shape && <Framed photo={hero} aspect={shape.aspect} alt="Your post" />}
        </div>
        <p className="eyebrow">
          Hero and {Math.max(0, props.heroes.length - 1)} runner{props.heroes.length - 1 === 1 ? '' : 's'}-up
        </p>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
          {props.heroes.map((id) => (
            <Thumb key={id} photo={byId.get(id)!} on={edit.hero === id} off={edit.hero !== id} label="Use this photo" onClick={() => props.onEdit({ ...edit, hero: id })} />
          ))}
        </div>
      </>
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

const OWN = 'own'

/** Pick a built-in track, your own file, or nothing. */
function MusicPicker(props: { value: MusicChoice; onChange: (m: MusicChoice) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const v = props.value
  const current = v.kind === 'none' ? 'none' : v.kind === 'file' ? OWN : v.id
  const options: Array<{ id: string; name: string; line: string }> = [
    ...TRACKS,
    { id: OWN, name: v.kind === 'file' ? 'Your track' : 'Your own', line: v.kind === 'file' ? v.name : 'A song file from this device' },
    { id: 'none', name: 'No music', line: 'Add a song in Instagram instead' },
  ]
  return (
    <section className="card">
      <h2>Music</h2>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {options.map((o) => (
          <button
            key={o.id}
            className={'chip' + (current === o.id ? ' on' : '')}
            style={{ flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: 0, borderRadius: 14, padding: '6px 12px', textAlign: 'left' }}
            aria-pressed={current === o.id}
            onClick={() => {
              if (o.id === OWN) file.current?.click()
              else if (o.id === 'none') props.onChange({ kind: 'none' })
              else props.onChange({ kind: 'track', id: o.id as (typeof TRACKS)[number]['id'] })
            }}
          >
            <span>{o.name}</span>
            <span className="small" style={{ fontWeight: 500, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
              {o.line}
            </span>
          </button>
        ))}
      </div>
      <input
        ref={file}
        type="file"
        accept="audio/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) props.onChange({ kind: 'file', name: f.name.replace(/\.[^.]+$/, ''), file: f })
          e.target.value = ''
        }}
      />
      <p className="small">
        The four tracks are made by this app and are free to post. With your own file, use music you have the rights to. The music fades out with the last shot and plays from the saved video.
      </p>
    </section>
  )
}

/** A looping preview drawn with the same code that exports the reel. Sound is off until asked for. */
function ReelPreview(props: { shots: Shot[]; byId: Map<string, Photo>; title: string; music: MusicChoice }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [playing, setPlaying] = useState(true)
  const [sound, setSound] = useState(false)
  const [audioError, setAudioError] = useState('')
  const key = props.shots.map((s) => s.join('+')).join('|')
  const music = props.music
  const musicKey = music.kind === 'none' ? 'none' : music.kind === 'file' ? 'file:' + music.name : music.id
  useEffect(() => {
    let raf = 0
    let alive = true
    let ac: AudioContext | null = null
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const tl = timeline(props.shots, props.byId)
    const want = playing && sound && music.kind !== 'none'
    setAudioError('')
    let loaded: ReelPiece[][] = []
    const pieces = loadPieces(
      props.shots.map((s) => {
        const framings = shotFramings(s, props.byId)
        return s.map((id, j) => ({ url: props.byId.get(id)!.url, framing: framings[j], clip: props.byId.get(id)!.clip }))
      }),
    ).then((p) => (loaded = p))
    const audio = want ? reelAudio(music, tl.total).catch(() => (setAudioError('Could not play that music file.'), null)) : Promise.resolve(null)
    void Promise.all([pieces, audio]).then(async ([shots, buffer]) => {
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
        drawReel(ctx, shots, tl, playing ? (performance.now() - t0) % tl.total : 0, canvas.width, canvas.height, props.title, [], playing)
        if (playing) raf = requestAnimationFrame(tick)
      }
      tick()
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      stopClips(loaded)
      void ac?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, playing, sound, musicKey, props.title])
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 8 }}>
      <div className="phone" style={{ width: 158, height: 280 }}>
        <canvas ref={ref} width={360} height={640} aria-label="Reel preview" role="img" />
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause preview' : 'Play preview'}
        </button>
        {music.kind !== 'none' && (
          <button className="btn" aria-pressed={sound} onClick={() => setSound(!sound)}>
            {sound ? 'Sound off' : 'Sound on'}
          </button>
        )}
      </div>
      {audioError && <div className="error">{audioError}</div>}
    </div>
  )
}
