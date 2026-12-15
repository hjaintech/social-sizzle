import { useEffect, useMemo, useState } from 'react'
import type { Chapter, Curation, Format, Moment, Photo } from './types'
import { curate } from './lib/curate'
import { detectMoment, momentTitle } from './lib/moment'
import { buildPlan, framesOf } from './lib/story'
import Dump from './screens/Dump'
import Picks from './screens/Picks'
import Details from './screens/Details'
import Choose from './screens/Choose'
import Arrange from './screens/Arrange'
import Finish from './screens/Finish'

type Step = 'dump' | 'picks' | 'details' | 'choose' | 'arrange' | 'finish'

/** What the user can still change after the plan is built. */
export interface Edit {
  chapters: Chapter[]
  slides: string[]
  hero: string
  heroes: string[]
  square: boolean
}

/**
 * The flow: dump -> picks -> details -> choose -> arrange -> finish.
 * The first three screens are shared; the format chosen on the fourth decides
 * what the last two show.
 */
export default function App() {
  const [step, setStep] = useState<Step>('dump')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [curation, setCuration] = useState<Curation | null>(null)
  const [detected, setDetected] = useState<Moment | null>(null)
  const [moment, setMoment] = useState<Moment | null>(null)
  const [format, setFormat] = useState<Format>('reel')
  const [edit, setEdit] = useState<Edit | null>(null)

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [step])

  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos])
  const title = moment ? momentTitle(moment) : ''
  const frames = useMemo(() => (edit && curation ? framesOf(edit.chapters, curation.score) : []), [edit, curation])

  const home = () => {
    if (step === 'dump' || window.confirm('Start over? Your picks and details will be cleared.')) restart()
  }
  function restart() {
    photos.forEach((p) => URL.revokeObjectURL(p.url))
    setPhotos([])
    setCuration(null)
    setDetected(null)
    setMoment(null)
    setEdit(null)
    setStep('dump')
  }

  function toDetails() {
    if (!curation) return
    const kept = curation.keptIds.map((id) => byId.get(id)).filter((p): p is Photo => !!p)
    const found = detectMoment(kept)
    setDetected(found)
    // keep answers already given if the user came back to swap a photo
    setMoment(moment ? { ...found, kind: moment.kind ?? found.kind, name: moment.name, who: moment.who, highlight: moment.highlight, voice: moment.voice } : found)
    setStep('details')
  }

  function toChoose() {
    if (!curation || !moment) return
    const plan = buildPlan(photos, curation, moment)
    setEdit({ chapters: plan.chapters, slides: plan.slides, hero: plan.heroes[0], heroes: plan.heroes, square: false })
    setStep('choose')
  }

  if (step === 'dump' || !curation) {
    return (
      <Dump
        photos={photos}
        onPhotos={setPhotos}
        onHome={home}
        onNext={() => {
          setCuration(curate(photos))
          setMoment(null)
          setStep('picks')
        }}
      />
    )
  }
  if (step === 'picks' || !moment || !detected) {
    return <Picks photos={photos} curation={curation} onChange={setCuration} onNext={toDetails} onBack={() => setStep('dump')} onHome={home} />
  }
  if (step === 'details' || !edit) {
    return <Details moment={moment} detected={detected} kept={curation.keptIds.length} onChange={setMoment} onNext={toChoose} onBack={() => setStep('picks')} onHome={home} />
  }
  if (step === 'choose') {
    return (
      <Choose
        edit={edit}
        frames={frames.length}
        byId={byId}
        kept={curation.keptIds.length}
        onHome={home}
        onBack={() => setStep('details')}
        onPick={(f) => {
          setFormat(f)
          setStep('arrange')
        }}
      />
    )
  }
  if (step === 'arrange') {
    return <Arrange format={format} edit={edit} title={title} frames={frames} byId={byId} heroes={edit.heroes} onEdit={setEdit} onNext={() => setStep('finish')} onBack={() => setStep('choose')} onHome={home} />
  }
  return (
    <Finish
      format={format}
      edit={edit}
      moment={moment}
      title={title}
      frames={frames}
      byId={byId}
      onVoice={(voice) => setMoment({ ...moment, voice })}
      onBack={() => setStep('arrange')}
      onRestart={restart}
      onHome={home}
    />
  )
}
