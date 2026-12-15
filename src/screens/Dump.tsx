import { useEffect, useRef, useState } from 'react'
import type { Photo } from '../types'
import { ingestFiles, MAX_PHOTOS, warmUp } from '../lib/ingest'
import { makeSample, type SampleId } from '../lib/sample'
import { Cta, Shell, Thumb } from '../ui'

export default function Dump(props: { photos: Photo[]; onPhotos: (p: Photo[]) => void; onNext: () => void; onHome: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [notice, setNotice] = useState('')
  const [over, setOver] = useState(false)
  const [help, setHelp] = useState(false)
  /** photos read so far from the selection being added, shown as they come */
  const [incoming, setIncoming] = useState<Photo[]>([])
  /**
   * The picker is open or has just closed. On iPhone the phone converts the
   * picked photos and re-encodes any videos before the page gets a single
   * file, with nothing on screen, so the wait is shown from the tap.
   */
  const [picking, setPicking] = useState(false)
  const { photos } = props
  const empty = !photos.length && !progress && !picking
  const shown = incoming.length ? [...photos, ...incoming] : photos

  // the models and import workers take a while to start, so they start while this screen is up
  useEffect(() => {
    const t = setTimeout(warmUp, 400)
    return () => clearTimeout(t)
  }, [])

  function choose() {
    setPicking(true)
    input.current?.click()
  }

  // the picker was closed without choosing anything
  useEffect(() => {
    const el = input.current
    const stop = () => setPicking(false)
    el?.addEventListener('cancel', stop)
    return () => el?.removeEventListener('cancel', stop)
  }, [])

  async function add(files: File[]) {
    setPicking(false)
    if (!files.length || progress) return
    setNotice('')
    setIncoming([])
    const result = await ingestFiles(
      files,
      (done, total) => setProgress({ done, total }),
      (p) => setIncoming((prev) => [...prev, p]),
    )
    setProgress(null)
    setIncoming([])
    const all = [...photos, ...result.photos].sort((a, b) => a.takenAt - b.takenAt)
    const notes: string[] = []
    const unplayable = result.skippedVideos - result.shortVideos
    if (unplayable) notes.push(`${unplayable} video${unplayable > 1 ? 's' : ''} could not be opened in this browser.`)
    if (result.shortVideos) notes.push(`${result.shortVideos} video${result.shortVideos > 1 ? 's' : ''} under a second skipped.`)
    if (result.skippedOther) notes.push(`${result.skippedOther} file${result.skippedOther > 1 ? 's' : ''} skipped.`)
    if (all.length > MAX_PHOTOS) notes.push(`Kept the first ${MAX_PHOTOS}.`)
    if (!result.photos.length && !notes.length) notes.push('No photos or videos found.')
    setNotice(notes.join(' '))
    props.onPhotos(all.slice(0, MAX_PHOTOS))
  }

  async function sample(id: SampleId) {
    if (progress) return
    setPicking(false)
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
        className={`card drop${over ? ' over' : ''}${shown.length ? '' : ' empty'}`}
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
        {shown.length > 0 && (
          <>
            <div className="row between" style={{ width: '100%', textAlign: 'left' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 17 }}>{addedLine(shown)}</div>
                {!progress && <div className="small">{locationLine(shown)}</div>}
              </div>
              {!progress && (
                <button className="link" onClick={() => props.onPhotos([])}>
                  Clear
                </button>
              )}
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', width: '100%' }}>
              {shown.slice(0, shown.length > 16 ? 15 : 16).map((p) => (
                <Thumb key={p.id} photo={p} />
              ))}
              {shown.length > 16 && <div className="more">+{shown.length - 15}</div>}
            </div>
          </>
        )}
        {progress ? (
          <div className="stack" style={{ width: '100%', margin: shown.length ? 'auto 0 0' : 'auto 0', padding: shown.length ? 0 : 24 }}>
            <div className="small">
              Reading… {progress.done}/{progress.total}
            </div>
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
          </div>
        ) : picking ? (
          <div className="stack" style={{ width: '100%', margin: shown.length ? 'auto 0 0' : 'auto 0', padding: shown.length ? 0 : 24 }}>
            <div className="small">Getting your photos ready…</div>
            <div className="progress waiting" role="progressbar" aria-label="Getting files">
              <div />
            </div>
            <div className="small">
              Videos and big selections take longer.{' '}
              <button className="link" onClick={choose}>
                Choose again
              </button>
            </div>
          </div>
        ) : empty ? (
          <button className="drop-hit" onClick={choose}>
            <span className="drop-icon" aria-hidden="true">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#17131c" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="5" width="18" height="14" rx="3" />
                <circle cx="9" cy="10" r="1.6" />
                <path d="M21 16l-5-5-8 8" />
              </svg>
            </span>
            <span className="drop-label">Choose photos and videos</span>
          </button>
        ) : (
          <button className="btn butter" style={{ marginTop: 'auto' }} onClick={choose}>
            Add more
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

      {notice && <div className="error">{notice}</div>}

      {!photos.length && !progress && (
        <section className="stack">
          <p className="eyebrow">Or try a sample</p>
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

/** iPhones and iPads, including iPads that report themselves as a Mac */
const IOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

/**
 * Whether the photos carry a location, so it is plain before the details
 * screen why a place was or was not found. The iPhone photo picker drops the
 * location unless it is turned on under Options at the top of the picker.
 */
function locationLine(items: Photo[]): string {
  const stills = items.filter((p) => !p.clip)
  if (!stills.length) return ''
  const located = stills.filter((p) => p.geo).length
  if (located === stills.length) return stills.length > 1 ? 'Location found in every photo' : 'Location found'
  if (located) return `Location found in ${located} of ${stills.length} photos`
  return IOS ? 'No location in these photos. To include it, tap Clear and add them again: in the photo picker, tap Options at the top and turn on Location.' : 'No location in these photos'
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
