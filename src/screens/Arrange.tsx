import { useEffect, useMemo, useRef, useState } from 'react'
import type { Format, Photo } from '../types'
import { drawReel, loadImage } from '../lib/render'
import { frame, postShape } from '../lib/frame'
import { layoutCollage } from '../lib/collage'
import { clock, reelMs } from '../lib/story'
import { CollageView, Cta, Framed, Seg, Shell, Thumb } from '../ui'
import type { Edit } from '../App'

const LABEL: Record<Format, string> = { reel: 'reel', story: 'story', carousel: 'seamless carousel', post: 'post' }

/** Screen 5. One component, four bodies: the layout each format needs before it is finished. */
export default function Arrange(props: {
  format: Format
  edit: Edit
  title: string
  frames: Array<{ photoId: string; sticker: string; label: string }>
  byId: Map<string, Photo>
  heroes: string[]
  onEdit: (e: Edit) => void
  onNext: () => void
  onBack: () => void
  onHome: () => void
}) {
  const { format, edit, byId } = props
  const shots = edit.chapters.flatMap((c) => c.photoIds)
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
          {edit.chapters.length} chapter{edit.chapters.length > 1 ? 's' : ''} · {shots.length} shot{shots.length > 1 ? 's' : ''}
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
                {clock(shots.indexOf(c.photoIds[0]) * 2000)} · {c.photoIds.length} shot{c.photoIds.length > 1 ? 's' : ''}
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
    sub = 'Strongest shot opens, then the story in order. Each shot holds about 2 seconds. Wide shots stay wide.'
    note = `${shots.length} shots · ${clock(reelMs(shots.length))} · 9:16 reel`
    body = (
      <>
        <ReelPreview photos={shots.map((id) => byId.get(id)!)} title={props.title} />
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
            <figure className="frame" key={f.photoId + i}>
              <div className="box">
                {byId.get(f.photoId) && <Framed photo={byId.get(f.photoId)!} aspect={9 / 16} allowFit />}
                <span className="sticker">{i === 0 ? props.title : f.sticker}</span>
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
      footer={
        <>
          <Cta onClick={props.onNext}>{cta}</Cta>
          <p className="note">
            {note}.{' '}
            <button className="link" style={{ minHeight: 0 }} onClick={props.onBack}>
              Change format
            </button>
          </p>
        </>
      }
    >
      <h1>{heading}</h1>
      <p className="sub">{sub}</p>
      {body}
    </Shell>
  )
}

/** A looping, muted preview drawn with the same code that exports the reel. */
function ReelPreview(props: { photos: Photo[]; title: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [playing, setPlaying] = useState(true)
  const key = props.photos.map((p) => p.id).join('|')
  useEffect(() => {
    let raf = 0
    let alive = true
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const framings = props.photos.map((p) => frame(p, 9 / 16, { allowFit: true }))
    void Promise.all(props.photos.map((p) => loadImage(p.url))).then((imgs) => {
      if (!alive) return
      const total = reelMs(imgs.length)
      const t0 = performance.now()
      const tick = () => {
        if (!alive) return
        drawReel(ctx, imgs, framings, playing ? (performance.now() - t0) % total : 0, canvas.width, canvas.height, props.title)
        if (playing) raf = requestAnimationFrame(tick)
      }
      tick()
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, playing, props.title])
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 8 }}>
      <div className="phone" style={{ width: 158, height: 280 }}>
        <canvas ref={ref} width={360} height={640} aria-label="Reel preview" role="img" />
      </div>
      <button className="btn" onClick={() => setPlaying(!playing)}>
        {playing ? 'Pause preview' : 'Play preview'}
      </button>
    </div>
  )
}
