import { useState } from 'react'
import type { AsideReason, Curation, Photo } from '../types'
import { asideCounts, similarKept, togglePhoto } from '../lib/curate'
import { AiWait, Cta, Framed, Shell, Thumb } from '../ui'

const REASON: Record<AsideReason, string> = { lookalike: 'Similar', blurry: 'Blurry', dark: 'Too dark', eyes: 'Eyes closed', dropped: 'Removed' }

export default function Picks(props: {
  photos: Photo[]
  curation: Curation
  /** the AI check for sideways photos is running */
  checking: boolean
  onChange: (c: Curation) => void
  onNext: () => void
  onBack: () => void
  onHome: () => void
}) {
  const { photos, curation } = props
  const [showAside, setShowAside] = useState(false)
  // straightened by the app (not just the camera tag); the app decides, the user is only told
  const straightened = photos.filter((p) => p.upright && (p.upright.by === 'photo' || p.upright.by === 'ai'))
  const byId = new Map(photos.map((p) => [p.id, p]))
  const kept = curation.keptIds.map((id) => byId.get(id)!).filter(Boolean)
  const counts = asideCounts(curation)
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
      <p className="sub">The best take of every moment. Tap one to drop it.</p>
      {props.checking && (
        <p className="small">
          <AiWait>Checking which way is up</AiWait>
        </p>
      )}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        {kept.map((p) => (
          <Thumb key={p.id} photo={p} label={`Drop ${p.name}`} onClick={() => props.onChange(togglePhoto(curation, photos, p.id))} />
        ))}
      </div>

      <section className="aside-note">
        {asideList.length > 0 ? (
          <p className="small">
            Set aside {asideList.length}, never deleted:{' '}
            {[
              counts.lookalike && `${counts.lookalike} similar to a photo you kept`,
              counts.soft && `${counts.soft} blurry or too dark`,
              counts.eyes && `${counts.eyes} with eyes closed`,
              counts.dropped && `${counts.dropped} removed by you`,
            ]
              .filter(Boolean)
              .join(', ')}
            .
          </p>
        ) : (
          <p className="small">Nothing set aside.</p>
        )}
        {straightened.length > 0 && <p className="small">{straightened.length} straightened.</p>}
        {asideList.length > 0 && (
          <button className="link" onClick={() => setShowAside(!showAside)}>
            {showAside ? 'Hide' : 'Review'} the {asideList.length} set aside
          </button>
        )}
      </section>
      {showAside && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          {asideList.map((p) => {
            const keptId = similarKept(curation, p.id)
            const twin = keptId ? byId.get(keptId) : undefined
            return (
              <figure className="aside" key={p.id}>
                <Thumb photo={p} off badge={REASON[curation.aside[p.id]]} label={`Bring back ${p.name}`} onClick={() => props.onChange(togglePhoto(curation, photos, p.id))} />
                {twin && (
                  <span className="vs" title="The similar photo you kept">
                    <Framed photo={twin} aspect={1} />
                  </span>
                )}
              </figure>
            )
          })}
        </div>
      )}
      {showAside && <p className="small">Tap one to bring it back. A small corner photo is the similar one you kept.</p>}
    </Shell>
  )
}
