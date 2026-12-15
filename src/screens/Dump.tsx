import { useEffect, useRef, useState } from 'react'
import type { Photo } from '../types'
import { ingestFiles, MAX_PHOTOS } from '../lib/ingest'
import { makeSample, type SampleId } from '../lib/sample'
import { Cta, Shell, Thumb } from '../ui'

export default function Dump(props: { photos: Photo[]; onPhotos: (p: Photo[]) => void; onNext: () => void; onHome: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [notice, setNotice] = useState('')
  const [over, setOver] = useState(false)
  const [help, setHelp] = useState(false)
  const { photos } = props
  const clipCount = photos.filter((p) => p.clip).length

  async function add(files: File[]) {
    if (!files.length || progress) return
    setNotice('')
    const result = await ingestFiles(files, (done, total) => setProgress({ done, total }))
    setProgress(null)
    const all = [...photos, ...result.photos].sort((a, b) => a.takenAt - b.takenAt)
    const notes: string[] = []
    if (result.skippedVideos) notes.push(`${result.skippedVideos} video${result.skippedVideos > 1 ? 's' : ''} left out: too short, or this browser cannot play ${result.skippedVideos > 1 ? 'them' : 'it'}.`)
    if (result.skippedOther) notes.push(`${result.skippedOther} file${result.skippedOther > 1 ? 's' : ''} could not be read or went past the limit.`)
    if (all.length > MAX_PHOTOS) notes.push(`Only the first ${MAX_PHOTOS} photos are used.`)
    if (!result.photos.length && !notes.length) notes.push('No photos or videos found in that selection.')
    setNotice(notes.join(' '))
    props.onPhotos(all.slice(0, MAX_PHOTOS))
  }

  async function sample(id: SampleId) {
    if (progress) return
    setNotice('')
    const made = await makeSample(id, (done, total) => setProgress({ done, total }))
    setProgress(null)
    props.onPhotos(made)
  }

  return (
    <Shell
      step={1}
      label="dump"
      onHome={props.onHome}
      footer={
        <>
          <Cta onClick={props.onNext} disabled={!photos.length || !!progress}>
            Make my post
          </Cta>
          <p className="note">
            <button className="link" onClick={() => setHelp(true)}>
              How it works
            </button>
          </p>
        </>
      }
    >
      <h1>
        Dump the <em>whole</em> roll.
      </h1>

      <section
        className={`card drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          void add(Array.from(e.dataTransfer.files))
        }}
      >
        {photos.length > 0 && (
          <>
            <div className="row between" style={{ width: '100%', textAlign: 'left' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 17 }}>{addedLine(photos)}</div>
              </div>
              <button className="link" onClick={() => props.onPhotos([])}>
                Clear
              </button>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', width: '100%' }}>
              {photos.slice(0, photos.length > 10 ? 9 : 10).map((p) => (
                <Thumb key={p.id} photo={p} />
              ))}
              {photos.length > 10 && <div className="more">+{photos.length - 9}</div>}
            </div>
          </>
        )}
        {progress ? (
          <div className="stack" style={{ width: '100%' }}>
            <div className="small">
              Reading your files… {progress.done}/{progress.total}
            </div>
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
          </div>
        ) : (
          <button className="btn butter" onClick={() => input.current?.click()}>
            {photos.length ? 'Add more' : 'Choose photos and videos'}
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*,video/*,.heic,.heif"
          multiple
          hidden
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />

      </section>

      {clipCount > 0 && <div className="small">Videos play in reels and stories. Carousels and posts show a still from them.</div>}
      {notice && <div className="error">{notice}</div>}

      {!photos.length && !progress && (
        <section className="stack">
          <p className="eyebrow">No photos handy? Try a sample</p>
          <div className="row wrap">
            <button className="chip" onClick={() => void sample('trip')}>
              A trip
            </button>
            <button className="chip" onClick={() => void sample('meal')}>
              A meal out
            </button>
            <button className="chip" onClick={() => void sample('event')}>
              An event
            </button>
          </div>
        </section>
      )}

      {help && <HowItWorks onClose={() => setHelp(false)} />}
    </Shell>
  )
}

function addedLine(items: Photo[]): string {
  const clips = items.filter((p) => p.clip).length
  const photos = items.length - clips
  const parts = [photos ? `${photos} photo${photos > 1 ? 's' : ''}` : '', clips ? `${clips} video${clips > 1 ? 's' : ''}` : ''].filter(Boolean)
  return `${parts.join(' and ')} added`
}

/** The how-it-works guide, kept off the first screen and opened on request. */
function HowItWorks(props: { onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [props])
  const steps: Array<[string, string]> = [
    ['var(--lime)', 'Add everything you shot, photos and videos together. On a computer you can drag a folder in.'],
    ['var(--sky)', 'It keeps the best shots and sets aside lookalikes, blurry and dark ones. Nothing is deleted.'],
    ['var(--lilac)', 'It works out what, where and when, and you fix anything it got wrong.'],
    ['var(--butter)', 'Pick a reel, story, seamless carousel or post. Videos play in reels and stories; carousels and posts show a still from them.'],
  ]
  return (
    <div className="sheet-back" onClick={props.onClose}>
      <section className="card sheet" role="dialog" aria-modal="true" aria-label="How it works" onClick={(e) => e.stopPropagation()}>
        <h2>How it works</h2>
        <ol className="steps">
          {steps.map(([color, text], i) => (
            <li key={i}>
              <span className="num" style={{ background: color }}>
                {i + 1}
              </span>
              {text}
            </li>
          ))}
        </ol>
        <p className="small">Your photos and videos are read on this device. AI features send only small previews, never full-size photos.</p>
        <button className="btn butter" onClick={props.onClose} autoFocus>
          Got it
        </button>
      </section>
    </div>
  )
}
