import { useRef, useState } from 'react'
import type { Photo } from '../types'
import { ingestFiles, MAX_PHOTOS } from '../lib/ingest'
import { makeSample, type SampleId } from '../lib/sample'
import { Cta, Shell, Thumb } from '../ui'

export default function Dump(props: { photos: Photo[]; onPhotos: (p: Photo[]) => void; onNext: () => void; onHome: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const clipInput = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [notice, setNotice] = useState('')
  const [over, setOver] = useState(false)
  const { photos } = props

  async function add(files: File[]) {
    if (!files.length || progress) return
    setNotice('')
    const result = await ingestFiles(files, (done, total) => setProgress({ done, total }))
    setProgress(null)
    const all = [...photos, ...result.photos].sort((a, b) => a.takenAt - b.takenAt)
    const notes: string[] = []
    if (result.skippedVideos) notes.push(`${result.skippedVideos} clip${result.skippedVideos > 1 ? 's' : ''} left out: too short, or this browser cannot play ${result.skippedVideos > 1 ? 'them' : 'it'}.`)
    if (result.skippedOther) notes.push(`${result.skippedOther} file${result.skippedOther > 1 ? 's' : ''} could not be read or went past the limit.`)
    if (all.length > MAX_PHOTOS) notes.push(`Only the first ${MAX_PHOTOS} photos are used.`)
    if (!result.photos.length && !notes.length) notes.push('No photos or clips found in that selection.')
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
          <p className="note">Runs on your phone. Nothing is uploaded.</p>
        </>
      }
    >
      <h1>
        Dump the <em>whole</em> roll.
      </h1>
      <p className="sub">No picking, no sorting. Drop everything you shot and get a finished post back.</p>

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
                <div className="small">Ready when you are</div>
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
          <div className="row wrap" style={{ justifyContent: 'center', gap: 8 }}>
            <button className="btn butter" onClick={() => input.current?.click()}>
              {photos.length ? 'Add more photos' : 'Choose photos'}
            </button>
            <button className="btn" onClick={() => clipInput.current?.click()}>
              Add clips
            </button>
          </div>
        )}
        {!progress && <div className="small">Clips go in the reel, a few seconds of each. Pick them on their own: phones take a while to prepare video.</div>}
        {!photos.length && !progress && <div className="small no-touch">or drag a folder of photos and clips here</div>}
        <input
          ref={input}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          hidden
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />

        {/* a separate picker, so choosing photos never waits on a phone preparing video */}
        <input
          ref={clipInput}
          type="file"
          accept="video/*"
          multiple
          hidden
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </section>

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

      <section className="stack">
        <p className="eyebrow">One tap does the rest</p>
        <ol className="steps">
          <li>
            <span className="num" style={{ background: 'var(--lime)' }}>
              1
            </span>
            Picks the best shots, drops the lookalikes
          </li>
          <li>
            <span className="num" style={{ background: 'var(--sky)' }}>
              2
            </span>
            Works out what, where and when
          </li>
          <li>
            <span className="num" style={{ background: 'var(--lilac)' }}>
              3
            </span>
            Builds a reel, story, seamless carousel or post
          </li>
        </ol>
      </section>
    </Shell>
  )
}

function addedLine(items: Photo[]): string {
  const clips = items.filter((p) => p.clip).length
  const photos = items.length - clips
  const parts = [photos ? `${photos} photo${photos > 1 ? 's' : ''}` : '', clips ? `${clips} clip${clips > 1 ? 's' : ''}` : ''].filter(Boolean)
  return `${parts.join(' and ')} added`
}
