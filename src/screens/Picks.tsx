import { useState } from 'react'
import type { AsideReason, Curation, Photo, Turn } from '../types'
import { asideCounts, similarKept, swapKeep, togglePhoto } from '../lib/curate'
import { turnOf } from '../lib/ingest'
import { Cta, Framed, Shell, Thumb } from '../ui'

const REASON: Record<AsideReason, string> = { lookalike: 'Similar photo kept', blurry: 'Blurry', dark: 'Too dark', eyes: 'Eyes closed', dropped: 'Removed by you' }

export default function Picks(props: {
  photos: Photo[]
  curation: Curation
  /** the AI check for sideways photos is running */
  checking: boolean
  checkError: string
  onTurn: (id: string, next: (p: Photo) => Turn) => void
  onChange: (c: Curation) => void
  onNext: () => void
  onBack: () => void
  onHome: () => void
}) {
  const { photos, curation } = props
  const [allSets, setAllSets] = useState(false)
  const [showAside, setShowAside] = useState(false)
  const [turning, setTurning] = useState(false)
  // straightened by the app (not by the camera tag, not by the user), so the user can undo it
  const straightened = photos.filter((p) => p.upright && (p.upright.by === 'photo' || p.upright.by === 'ai'))
  const byId = new Map(photos.map((p) => [p.id, p]))
  const kept = curation.keptIds.map((id) => byId.get(id)!).filter(Boolean)
  const counts = asideCounts(curation)
  const groups = allSets ? curation.groups : curation.groups.slice(0, 2)
  const asideList = photos.filter((p) => curation.aside[p.id])

  return (
    <Shell
      step={2}
      label="best shots"
      onHome={props.onHome}
      onBack={props.onBack}
      footer={
        <>
          <Cta onClick={props.onNext} disabled={!kept.length}>
            Looks right, continue
          </Cta>
          <p className="note">No review needed.</p>
        </>
      }
    >
      <h1>
        Kept <em>{kept.length}</em> of {photos.length}.
      </h1>
      <p className="sub">The sharpest take of every moment. The rest is set aside, never deleted.</p>
      <ul className="tags">
        {counts.lookalike > 0 && <li className="tag">{counts.lookalike} similar to a kept photo</li>}
        {counts.soft > 0 && <li className="tag">{counts.soft} blurry or too dark</li>}
        {counts.eyes > 0 && <li className="tag">{counts.eyes} with eyes closed</li>}
        {counts.dropped > 0 && <li className="tag">{counts.dropped} removed by you</li>}
        {!asideList.length && <li className="tag">Nothing set aside</li>}
        {straightened.length > 0 && <li className="tag">{straightened.length} straightened</li>}
        {props.checking && <li className="tag">Checking which way is up</li>}
      </ul>
      {props.checkError && <div className="error">Could not check for sideways photos. {props.checkError}</div>}

      {groups.map((g) => (
        <section className="card" key={g.id}>
          <div className="row between">
            <h2>
              {g.ids.length} lookalikes · keeping 1
            </h2>
            <span className="small">Tap to swap</span>
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            {g.ids.slice(0, 8).map((id, i) => {
              const p = byId.get(id)
              if (!p) return null
              return (
                <Thumb
                  key={id}
                  photo={p}
                  ratio="4 / 3"
                  on={g.keepId === id}
                  off={g.keepId !== id}
                  badge={i === 0 ? (g.ids.some((o) => byId.get(o)?.f.eyes?.closed) && !p.f.eyes?.closed ? 'Eyes open' : 'Sharpest') : undefined}
                  label={`Keep take ${i + 1}`}
                  onClick={() => props.onChange(swapKeep(curation, photos, g.id, id))}
                />
              )
            })}
          </div>
        </section>
      ))}
      {curation.groups.length > 2 && (
        <button className="link" onClick={() => setAllSets(!allSets)}>
          {allSets ? 'Show fewer sets' : `Show all ${curation.groups.length} lookalike sets`}
        </button>
      )}

      <div className="row between">
        <p className="eyebrow">{turning ? 'Tap a photo to turn it a quarter' : `The ${kept.length} that made it · tap to drop one`}</p>
        <button className="link" style={{ minHeight: 0 }} onClick={() => setTurning(!turning)} aria-pressed={turning}>
          {turning ? 'Done turning' : 'Turn a photo'}
        </button>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}>
        {kept.map((p) =>
          turning ? (
            <Thumb key={p.id} photo={p} off={!!p.clip} label={p.clip ? `${p.name} is a clip and plays as filmed` : `Turn ${p.name} a quarter clockwise`} onClick={() => props.onTurn(p.id, (x) => ({ ...turnOf(x), quarter: turnOf(x).quarter + 1 }))} />
          ) : (
            <Thumb key={p.id} photo={p} label={`Drop ${p.name}`} onClick={() => props.onChange(togglePhoto(curation, photos, p.id))} />
          ),
        )}
      </div>

      {straightened.length > 0 && (
        <>
          <p className="eyebrow">Straightened for you · tap to undo</p>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            {straightened.map((p) => {
              const t = turnOf(p)
              return (
                <Thumb
                  key={p.id}
                  photo={p}
                  badge={t.quarter ? 'Turned' : 'Leveled'}
                  label={`Undo straightening ${p.name}`}
                  onClick={() => props.onTurn(p.id, (x) => ({ ...turnOf(x), quarter: 0, tilt: 0 }))}
                />
              )
            })}
          </div>
        </>
      )}

      {asideList.length > 0 && (
        <button className="link" onClick={() => setShowAside(!showAside)}>
          {showAside ? 'Hide' : 'Review'} the {asideList.length} set aside
        </button>
      )}
      {showAside && (
        <>
          <p className="eyebrow">Set aside · tap to bring one back</p>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            {asideList.map((p) => {
              const keptId = similarKept(curation, p.id)
              const kept = keptId ? byId.get(keptId) : undefined
              return (
                <figure className="aside" key={p.id}>
                  <Thumb photo={p} off badge={curation.aside[p.id] === 'lookalike' && !kept ? 'Similar to another' : REASON[curation.aside[p.id]]} label={`Bring back ${p.name}`} onClick={() => props.onChange(togglePhoto(curation, photos, p.id))} />
                  {kept && (
                    <figcaption className="small">
                      <span className="vs">
                        <Framed photo={kept} aspect={1} />
                      </span>
                      <span>This similar photo is in your picks.</span>
                    </figcaption>
                  )}
                </figure>
              )
            })}
          </div>
        </>
      )}
    </Shell>
  )
}
