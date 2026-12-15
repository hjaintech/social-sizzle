import { useState } from 'react'
import type { AsideReason, Curation, Photo } from '../types'
import { asideCounts, swapKeep, togglePhoto } from '../lib/curate'
import { Cta, Shell, Thumb } from '../ui'

const REASON: Record<AsideReason, string> = { lookalike: 'Lookalike', blurry: 'Blurry', dark: 'Too dark', extra: 'Extra' }

export default function Picks(props: { photos: Photo[]; curation: Curation; onChange: (c: Curation) => void; onNext: () => void; onBack: () => void; onHome: () => void }) {
  const { photos, curation } = props
  const [allSets, setAllSets] = useState(false)
  const [showAside, setShowAside] = useState(false)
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
      footer={
        <>
          <Cta onClick={props.onNext} disabled={!kept.length}>
            Looks right, continue
          </Cta>
          <p className="note">
            No review needed.{' '}
            <button className="link" style={{ minHeight: 0 }} onClick={props.onBack}>
              Back
            </button>
          </p>
        </>
      }
    >
      <h1>
        Kept <em>{kept.length}</em> of {photos.length}.
      </h1>
      <p className="sub">The sharpest take of every moment. The rest is set aside, never deleted.</p>
      <ul className="tags">
        {counts.lookalike > 0 && <li className="tag">{counts.lookalike} lookalike{counts.lookalike > 1 ? 's' : ''}</li>}
        {counts.soft > 0 && <li className="tag">{counts.soft} blurry or dark</li>}
        {counts.extra > 0 && <li className="tag">{counts.extra} more than needed</li>}
        {!asideList.length && <li className="tag">Nothing set aside</li>}
      </ul>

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
                  badge={i === 0 ? 'Sharpest' : undefined}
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

      <p className="eyebrow">The {kept.length} that made it · tap to drop one</p>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}>
        {kept.map((p) => (
          <Thumb key={p.id} photo={p} label={`Drop ${p.name}`} onClick={() => props.onChange(togglePhoto(curation, photos, p.id))} />
        ))}
      </div>

      {asideList.length > 0 && (
        <button className="link" onClick={() => setShowAside(!showAside)}>
          {showAside ? 'Hide' : 'Review'} the {asideList.length} set aside
        </button>
      )}
      {showAside && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          {asideList.map((p) => (
            <Thumb key={p.id} photo={p} off badge={REASON[curation.aside[p.id]]} label={`Bring back ${p.name}`} onClick={() => props.onChange(togglePhoto(curation, photos, p.id))} />
          ))}
        </div>
      )}
    </Shell>
  )
}
