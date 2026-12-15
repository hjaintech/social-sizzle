import { useEffect, useMemo, useRef, useState } from 'react'
import type { Chapter, Curation, Format, Kind, Moment, Photo } from './types'
import { aiErrorText, guessKindWithAI, saveKey, savedKey } from './ai/kindGuess'
import { curate } from './lib/curate'
import { detectMoment, momentTitle } from './lib/moment'
import { buildPlan, framesOf } from './lib/story'
import { suggestTrack, type MusicChoice } from './lib/music'
import Dump from './screens/Dump'
import Picks from './screens/Picks'
import Details from './screens/Details'
import Choose from './screens/Choose'
import Arrange from './screens/Arrange'
import Finish from './screens/Finish'

type Step = 'dump' | 'picks' | 'details' | 'choose' | 'arrange' | 'finish'

/** Who settled the kind: the on-device first guess, the optional AI guess, or the user. */
export type KindBy = 'photos' | 'ai' | 'you'
export interface AiGuessState {
  status: 'idle' | 'working' | 'done' | 'failed'
  /** what the AI saw, when it guessed */
  reason: string
  error: string
}
const AI_IDLE: AiGuessState = { status: 'idle', reason: '', error: '' }

/** What the user can still change after the plan is built. */
export interface Edit {
  chapters: Chapter[]
  slides: string[]
  hero: string
  heroes: string[]
  square: boolean
  /** reel: stack two wide photos in one split shot */
  pairWide: boolean
  /** reel: what plays under it */
  music: MusicChoice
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
  const [kindBy, setKindBy] = useState<KindBy>('photos')
  const kindByRef = useRef<KindBy>('photos')
  const [aiKey, setAiKey] = useState(savedKey)
  const [ai, setAi] = useState<AiGuessState>(AI_IDLE)
  const aiRun = useRef<AbortController | null>(null)

  function settleKind(by: KindBy) {
    kindByRef.current = by
    setKindBy(by)
  }

  /**
   * Asks the AI for a better guess. It does not override a kind the user
   * picked, unless the user pressed "guess again" (force).
   */
  function askAI(kept: Photo[], key: string, force = false) {
    aiRun.current?.abort()
    if (!key || !kept.length) return setAi(AI_IDLE)
    const run = new AbortController()
    aiRun.current = run
    setAi({ status: 'working', reason: '', error: '' })
    guessKindWithAI(kept, key, run.signal).then(
      (g) => {
        if (run.signal.aborted) return
        setAi({ status: 'done', reason: g.reason, error: '' })
        if (kindByRef.current === 'you' && !force) return
        settleKind('ai')
        setMoment((m) => (m ? { ...m, kind: g.kind, highlight: m.kind === g.kind ? m.highlight : '' } : m))
      },
      (e) => {
        if (run.signal.aborted) return
        setAi({ status: 'failed', reason: '', error: aiErrorText(e) })
      },
    )
  }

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
    aiRun.current?.abort()
    setAi(AI_IDLE)
    settleKind('photos')
    setStep('dump')
  }

  function toDetails() {
    if (!curation) return
    const kept = curation.keptIds.map((id) => byId.get(id)).filter((p): p is Photo => !!p)
    const found = detectMoment(kept)
    setDetected(found)
    // keep answers already given if the user came back to swap a photo; a
    // kind the user picked stays, a guessed one is guessed again
    const keepKind = moment && kindBy === 'you'
    if (!keepKind) settleKind('photos')
    setMoment(moment ? { ...found, kind: keepKind ? moment.kind : found.kind, name: moment.name, who: moment.who, highlight: moment.highlight, voice: moment.voice } : found)
    if (!keepKind) askAI(kept, aiKey)
    setStep('details')
  }

  function toChoose() {
    if (!curation || !moment) return
    const plan = buildPlan(photos, curation, moment)
    setEdit({ chapters: plan.chapters, slides: plan.slides, hero: plan.heroes[0], heroes: plan.heroes, square: false, pairWide: edit?.pairWide ?? true, music: edit?.music ?? { kind: 'track', id: suggestTrack(moment.kind) } })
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
          settleKind('photos')
          setStep('picks')
        }}
      />
    )
  }
  if (step === 'picks' || !moment || !detected) {
    return <Picks photos={photos} curation={curation} onChange={setCuration} onNext={toDetails} onBack={() => setStep('dump')} onHome={home} />
  }
  if (step === 'details' || !edit) {
    const kept = curation.keptIds.map((id) => byId.get(id)).filter((p): p is Photo => !!p)
    return (
      <Details
        moment={moment}
        detected={detected}
        kept={kept.length}
        kindBy={kindBy}
        ai={ai}
        hasKey={!!aiKey}
        onChange={setMoment}
        onPickKind={(kind: Kind) => {
          settleKind('you')
          setMoment({ ...moment, kind, highlight: moment.kind === kind ? moment.highlight : '' })
        }}
        onAskAI={() => askAI(kept, aiKey, true)}
        onKey={(key) => {
          saveKey(key)
          setAiKey(key)
          if (key) {
            if (kindBy !== 'you') askAI(kept, key)
          } else {
            aiRun.current?.abort()
            setAi(AI_IDLE)
          }
        }}
        onNext={toChoose}
        onBack={() => setStep('picks')}
        onHome={home}
      />
    )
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
