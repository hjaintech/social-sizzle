import type { ReactNode } from 'react'
import type { Format, Photo } from '../types'
import { clock } from '../lib/story'
import { reelShots, timeline } from '../lib/reel'
import { postShape } from '../lib/frame'
import { layoutCollage } from '../lib/collage'
import { Shell } from '../ui'
import type { Edit } from '../App'

const Chevron = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#17131c" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
    <path d="M9 5l7 7-7 7" />
  </svg>
)

/** Screen 4. Photos and details are settled, so each card can say exactly what it would make. */
export default function Choose(props: { edit: Edit; frames: number; byId: Map<string, Photo>; kept: number; onPick: (f: Format) => void; onBack: () => void; onHome: () => void }) {
  const { edit, byId } = props
  const shots = edit.chapters.flatMap((c) => c.photoIds)
  const reel = reelShots(edit.chapters, byId, edit.pairWide)
  const reelClips = reel.filter((s) => byId.get(s[0])?.clip).length
  const keptClips = shots.filter((id) => byId.get(id)?.clip).length
  const slides = layoutCollage(edit.slides.map((id) => byId.get(id)!), edit.square ? 1080 : 1350).slides
  const hero = byId.get(edit.hero)
  const shape = hero ? postShape(hero) : null
  const thumb = (id: string | undefined) => (id ? byId.get(id)?.thumb : undefined)
  const mini = (id: string | undefined, w: number, h: number, extra?: ReactNode, style?: React.CSSProperties) => (
    <span className="mini" style={{ display: 'block', width: w, height: h, ...style }}>
      {thumb(id) && <img src={thumb(id)} alt="" />}
      {extra}
    </span>
  )
  const option = (format: Format, name: string, desc: string, preview: ReactNode) => (
    <button className="option" onClick={() => props.onPick(format)}>
      <span className="pv">{preview}</span>
      <span className="grow stack" style={{ gap: 0 }}>
        <span style={{ fontWeight: 800, fontSize: 20, lineHeight: 1.2 }}>{name}</span>
        <span className="small">{desc}</span>
      </span>
      <Chevron />
    </button>
  )
  return (
    <Shell
      step={4}
      label="format"
      onHome={props.onHome}
      onBack={props.onBack}
      footer={
        <p className="note">Switch later without redoing your picks.</p>
      }
    >
      <h1>
        What are we <em>making</em>?
      </h1>
      <p className="sub">
        Your {props.kept} pick{props.kept > 1 ? 's' : ''} and their details work for all four. Pick one.
      </p>
      <nav className="stack" style={{ gap: 12 }} aria-label="Content type">
        {option(
          'reel',
          'Reel',
          `Vertical video. ${reel.length} shot${reel.length > 1 ? 's' : ''}${reelClips ? `, ${reelClips} of them videos` : ''}, ${clock(timeline(reel, byId).total)}.`,
          mini(
            shots[0],
            40,
            71,
            <span style={{ position: 'absolute', left: 9, top: 24, width: 18, height: 18, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="8" height="8" viewBox="0 0 24 24" fill="#17131c" aria-hidden="true">
                <path d="M8 5l11 7-11 7z" />
              </svg>
            </span>,
          ),
        )}
        {option('story', 'Story', `Tap-through frames. ${props.frames} frame${props.frames > 1 ? 's' : ''}, a sticker on each.`, mini(shots[1] ?? shots[0], 40, 71))}
        {option(
          'carousel',
          'Seamless carousel',
          `Swipe post. One collage of ${edit.slides.length} photos across ${slides} slide${slides > 1 ? 's' : ''}.${stillNote(edit.slides.filter((id) => byId.get(id)?.clip).length)}`,
          <span style={{ position: 'relative', display: 'block', width: 58, height: 60 }}>
            {mini(edit.slides[1] ?? edit.slides[0], 44, 55, null, { position: 'absolute', left: 14, top: 0 })}
            {mini(edit.slides[0], 44, 55, null, { position: 'absolute', left: 0, top: 5 })}
          </span>,
        )}
        {option('post', 'Post', `One photo. Your strongest shot, ${shape?.label ?? '4:5 portrait'}.${hero?.clip ? ' It is a still from a video: there are too few photos to pick from.' : keptClips ? ' Videos are left out.' : ''}`, shape && shape.aspect > 1 ? mini(edit.hero, 58, Math.round(58 / shape.aspect)) : mini(edit.hero, 52, 65))}
      </nav>
    </Shell>
  )
}

/** Carousels are still images: say so when videos are in one. */
function stillNote(n: number): string {
  return n ? ` ${n === 1 ? 'A video shows' : `${n} videos show`} as a still frame.` : ''
}
