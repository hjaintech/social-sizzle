import { useEffect, useState } from 'react'
import type { Kind, Moment, Voice } from '../types'
import type { AiField, AiGuessState, KindBy } from '../App'
import { KIND_LABEL, KINDS, dayCount, questionsFor, whenSub, whenText, whereText } from '../lib/moment'
import { Chip, Cta, Shell } from '../ui'

const stroke = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: '#17131c', strokeWidth: 2.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
const Pencil = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#544b5e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
  </svg>
)

/**
 * Screen 3. Three rows are read from the photos (what, where, when) and each
 * can be corrected. When the photos carry no location the Where row opens as
 * a text field straight away, so the same screen covers both cases.
 *
 * The What row always opens on a first guess, never a blank question: the
 * on-device guess from time and place, replaced by an AI guess from the
 * photos themselves when the user has added an API key. One tap changes it.
 * With a key, the AI also pre-fills who, the best part and (when the photos
 * carry no location) a venue it can read in them. Each is marked as a guess
 * until the user touches it.
 */
export default function Details(props: {
  moment: Moment
  detected: Moment
  kept: number
  kindBy: KindBy
  ai: AiGuessState
  aiFilled: Set<AiField>
  hasKey: boolean
  onChange: (m: Moment) => void
  onPickKind: (k: Kind) => void
  onAskAI: () => void
  onKey: (key: string) => void
  onNext: () => void
  onBack: () => void
  onHome: () => void
}) {
  const { moment: m, detected } = props
  const where = whereText(m)
  const noPlace = !whereText(detected).main
  const [editWhat, setEditWhat] = useState(false)
  const [editWhere, setEditWhere] = useState(noPlace)
  const [typedPlace, setTypedPlace] = useState(noPlace ? where.main : '')
  const [otherOpen, setOtherOpen] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const [typedKey, setTypedKey] = useState('')
  const { kindBy, ai } = props
  const q = questionsFor(m)
  const otherHighlight = otherOpen || (!!m.highlight && !q.highlights.includes(m.highlight))
  const guessed = (f: AiField) => props.aiFilled.has(f)
  const aiPlace = guessed('place') ? (m.places.find((p) => p.name)?.name ?? '') : ''
  // a venue the AI read off the photos lands in the place field, ready to edit
  useEffect(() => {
    if (aiPlace) {
      setTypedPlace(aiPlace)
      setEditWhere(true)
    }
  }, [aiPlace])
  const set = (patch: Partial<Moment>) => props.onChange({ ...m, ...patch })

  function typePlace(text: string) {
    setTypedPlace(text)
    const name = text.trim()
    // a typed place replaces the detected ones; clearing it brings them back
    set({ places: name ? [{ name, area: '', country: '', photoIds: detected.places.flatMap((p) => p.photoIds), start: m.start, end: m.end }] : detected.places })
  }

  const days = dayCount(m)
  const whatSub = m.kind === 'trip' ? `${days} day${days > 1 ? 's' : ''}, ${Math.max(1, m.places.filter((p) => p.name).length)} place${m.places.filter((p) => p.name).length > 1 ? 's' : ''}` : m.kind ? m.name || 'Add a name if it has one' : 'Pick one so the words fit'
  const guessNote =
    kindBy === 'you'
      ? ''
      : ai.status === 'working'
        ? 'First guess. Taking a closer look at your photos...'
        : kindBy === 'ai'
          ? `Guessed from your photos${ai.reason ? `: ${ai.reason.charAt(0).toLowerCase()}${ai.reason.slice(1)}` : ''}. Not right? Tap to change.`
          : 'First guess, from when and where. Not right? Tap to change.'

  return (
    <Shell
      step={3}
      label="details"
      onHome={props.onHome}
      footer={
        <>
          <Cta onClick={props.onNext}>Pick a format</Cta>
          <p className="note">
            Every question is optional.{' '}
            <button className="link" style={{ minHeight: 0 }} onClick={props.onBack}>
              Back
            </button>
          </p>
        </>
      }
    >
      <h1>
        Got the <em>details</em>.
      </h1>

      <section className="card">
        <div className="row between">
          <h2>Read from your photos</h2>
          <span className="small">Tap a row to fix it</span>
        </div>

        <button className="field" onClick={() => setEditWhat(!editWhat)} aria-expanded={editWhat}>
          <span className="icon" style={{ background: 'var(--pink-soft)' }}>
            <svg {...stroke}>
              <path d="M4 4h7l9 9-7 7-9-9z" />
              <circle cx="8.5" cy="8.5" r="1.5" />
            </svg>
          </span>
          <span className="grow stack" style={{ gap: 0 }}>
            <b>{m.kind ? KIND_LABEL[m.kind] : 'What was this?'}</b>
            <span className="small">{whatSub}</span>
            {guessNote && (
              <span className="small" aria-live="polite">
                {guessNote}
              </span>
            )}
          </span>
          <Pencil />
        </button>
        {editWhat && (
          <div className="stack">
            <div className="row wrap" role="group" aria-label="What this is">
              {KINDS.map((k) => (
                <Chip key={k} on={m.kind === k} onClick={() => props.onPickKind(k)}>
                  {KIND_LABEL[k].replace(/^An? /, '').replace(/^./, (c) => c.toUpperCase())}
                </Chip>
              ))}
            </div>
            <input className="input" aria-label="Name, optional" placeholder="Its name, if it has one (optional)" value={m.name} onChange={(e) => set({ name: e.target.value })} />
            {ai.status === 'failed' && ai.error && (
              <p className="small" role="status" style={{ margin: 0 }}>
                AI guess did not work: {ai.error}
              </p>
            )}
            {props.hasKey ? (
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="link" onClick={props.onAskAI} disabled={ai.status === 'working'}>
                  {ai.status === 'working' ? 'Looking at your photos...' : 'Guess again from the photos'}
                </button>
                <button className="link" onClick={() => props.onKey('')}>
                  Remove AI key
                </button>
              </div>
            ) : keyOpen ? (
              <form
                className="stack"
                style={{ gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault()
                  if (typedKey.trim()) props.onKey(typedKey.trim())
                  setTypedKey('')
                  setKeyOpen(false)
                }}
              >
                <input
                  className="input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Anthropic API key"
                  placeholder="Anthropic API key"
                  value={typedKey}
                  onChange={(e) => setTypedKey(e.target.value)}
                />
                <p className="small" style={{ margin: 0 }}>
                  With a key, up to 8 small previews of these photos are sent to Anthropic to guess what this was, who was there and the best part. No locations or full-size photos are sent. The key is kept in this browser only.
                </p>
                <div className="row" style={{ gap: 6 }}>
                  <button className="link" type="submit" disabled={!typedKey.trim()}>
                    Save key and guess
                  </button>
                  <button className="link" type="button" onClick={() => setKeyOpen(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setKeyOpen(true)}>
                Get a sharper guess with AI
              </button>
            )}
          </div>
        )}

        <button className="field" onClick={() => setEditWhere(!editWhere)} aria-expanded={editWhere}>
          <span className="icon" style={{ background: 'var(--sky)' }}>
            <svg {...stroke}>
              <path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z" />
              <circle cx="12" cy="11" r="2" />
            </svg>
          </span>
          <span className="grow stack" style={{ gap: 0 }}>
            <b>{where.main || 'Where was this?'}</b>
            <span className="small">{where.main ? (guessed('place') ? 'Read from your photos. Tap to change.' : typedPlace.trim() ? 'Typed by you' : where.sub) : m.located ? 'These spots are not on my map yet' : 'No location in these photos'}</span>
          </span>
          <Pencil />
        </button>
        {editWhere && <input className="input" aria-label="Place" placeholder="City, venue or area" value={typedPlace} onChange={(e) => typePlace(e.target.value)} />}

        <div className="field">
          <span className="icon" style={{ background: 'var(--butter)' }}>
            <svg {...stroke}>
              <rect x="4" y="5" width="16" height="15" rx="2" />
              <path d="M4 10h16M8 3v4M16 3v4" />
            </svg>
          </span>
          <span className="grow stack" style={{ gap: 0 }}>
            <b>{whenText(m)}</b>
            <span className="small">{whenSub(m)}</span>
          </span>
        </div>
      </section>

      <p className="eyebrow">{props.hasKey ? '3 quick questions' : "3 things photos can't tell me"}</p>

      <div className="stack" role="group" aria-label={q.whoQ} style={{ gap: 6 }}>
        <b>
          {q.whoQ} {guessed('who') && <span className="small">Guessed from your photos</span>}
        </b>
        <div className="row wrap" style={{ gap: 6 }}>
          {q.who.map((w) => (
            <Chip key={w} on={m.who === w} onClick={() => set({ who: m.who === w ? '' : w })}>
              {w}
            </Chip>
          ))}
        </div>
      </div>

      <div className="stack" role="group" aria-label={q.highlightQ} style={{ gap: 6 }}>
        <b>
          {q.highlightQ} {guessed('highlight') && <span className="small">Guessed from your photos</span>}
        </b>
        <div className="row wrap" style={{ gap: 6 }}>
          {q.highlights.map((h) => (
            <Chip
              key={h}
              on={!otherHighlight && m.highlight === h}
              onClick={() => {
                setOtherOpen(false)
                set({ highlight: m.highlight === h ? '' : h })
              }}
            >
              {h}
            </Chip>
          ))}
          <Chip
            on={otherHighlight}
            onClick={() => {
              setOtherOpen(!otherHighlight)
              set({ highlight: '' })
            }}
          >
            Other
          </Chip>
        </div>
        {otherHighlight && <input className="input" aria-label="Your highlight" placeholder="In a few words" value={m.highlight} onChange={(e) => set({ highlight: e.target.value })} />}
      </div>

      <div className="stack" role="group" aria-label="How should it sound?" style={{ gap: 6 }}>
        <b>How should it sound?</b>
        <div className="row wrap" style={{ gap: 6 }}>
          {(['warm', 'short', 'guide'] as Voice[]).map((v) => (
            <Chip key={v} on={m.voice === v} onClick={() => set({ voice: v })}>
              {v[0].toUpperCase() + v.slice(1)}
            </Chip>
          ))}
        </div>
      </div>
    </Shell>
  )
}
