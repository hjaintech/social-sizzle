import { useEffect, useMemo, useRef, useState } from 'react'
import type { Chapter, Curation, Format, Kind, Moment, Photo, Turn, TurnBy } from './types'
import { aiEnabled, aiErrorText } from './ai/client'
import { guessDetailsWithAI } from './ai/detailsGuess'
import { checkUprightWithAI } from './ai/upright'
import { namePlacesWithAI, renamed } from './ai/places'
import { turnOf, turnPhoto } from './lib/ingest'
import { curate } from './lib/curate'
import { detectMoment, momentTitle, questionsFor } from './lib/moment'
import { loadPlaceNames } from './lib/places'
import { buildPlan, framePhotoOf, framesOf } from './lib/story'
import { nameChaptersWithAI } from './ai/chapters'
import { type MusicChoice } from './lib/music'
import { rankMusic, type Vibe } from './lib/musicPick'
import Dump from './screens/Dump'
import Picks from './screens/Picks'
import Details from './screens/Details'
import Choose from './screens/Choose'
import Arrange from './screens/Arrange'
import Finish from './screens/Finish'

type Step = 'dump' | 'picks' | 'details' | 'choose' | 'arrange' | 'finish'
const STEPS: Step[] = ['dump', 'picks', 'details', 'choose', 'arrange', 'finish']

/** Who settled the kind: the on-device first guess, the optional AI guess, or the user. */
export type KindBy = 'photos' | 'ai' | 'you'
export interface AiGuessState {
  status: 'idle' | 'working' | 'done' | 'failed'
  /** what the AI saw, when it guessed */
  reason: string
  error: string
}
const AI_IDLE: AiGuessState = { status: 'idle', reason: '', error: '' }

/** Details-screen answers the AI can pre-fill. Once the user changes one, it is theirs. */
/** 'map' is the stops named by the AI from their GPS point and photos; typing a place replaces them. */
export type AiField = 'place' | 'map' | 'who' | 'highlight'

/** What the user can still change after the plan is built. */
export interface Edit {
  chapters: Chapter[]
  slides: string[]
  hero: string
  heroes: string[]
  square: boolean
  /** reel: collages the user asked to see one photo at a time (groupKey) */
  apart: string[]
  /** reel: what plays under it */
  music: MusicChoice
  /** the user chose the music; until then the app keeps picking the best fit */
  musicPicked?: boolean
}

/**
 * The flow: dump -> picks -> details -> choose -> arrange -> finish.
 * The first three screens are shared; the format chosen on the fourth decides
 * what the last two show.
 */
export default function App() {
  const [step, setStepNow] = useState<Step>('dump')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [curation, setCuration] = useState<Curation | null>(null)
  const [detected, setDetected] = useState<Moment | null>(null)
  const [moment, setMoment] = useState<Moment | null>(null)
  const [format, setFormat] = useState<Format>('reel')
  const [edit, setEdit] = useState<Edit | null>(null)
  const [kindBy, setKindBy] = useState<KindBy>('photos')
  const kindByRef = useRef<KindBy>('photos')
  /** whether the server has an AI key; AI features run on their own when it does */
  const [aiOn, setAiOn] = useState(false)
  useEffect(() => {
    void aiEnabled().then(setAiOn)
  }, [])
  const [ai, setAi] = useState<AiGuessState>(AI_IDLE)
  /** the AI is naming the stops from their GPS points */
  const [mapWorking, setMapWorking] = useState(false)
  const aiRun = useRef<AbortController | null>(null)
  /** answers currently showing the AI's guess */
  const [aiFilled, setAiFilled] = useState<Set<AiField>>(new Set())
  /** answers the user has set themselves; the AI leaves these alone */
  const touched = useRef(new Set<AiField>())
  const momentRef = useRef(moment)
  momentRef.current = moment

  // Turning photos upright. Turns run one at a time, each from the latest
  // photo, so quick taps and a late AI answer never undo each other.
  const photosRef = useRef(photos)
  photosRef.current = photos
  const turnQueue = useRef<Promise<void>>(Promise.resolve())
  const uprightSeen = useRef(new Set<string>())
  const uprightRun = useRef<AbortController | null>(null)
  const [upright, setUpright] = useState({ working: 0, error: '' })

  function turn(id: string, next: (p: Photo) => Turn | null, by: TurnBy) {
    turnQueue.current = turnQueue.current.then(async () => {
      const p = photosRef.current.find((x) => x.id === id)
      const t = p && next(p)
      // a clip plays as the phone filmed it; its still is not turned on its own
      if (!p || !t || p.clip) return
      try {
        const np = await turnPhoto(p, t, by)
        photosRef.current = photosRef.current.map((x) => (x.id === id ? np : x))
        setPhotos((ps) => ps.map((x) => (x.id === id ? np : x)))
      } catch {
        /* the photo stays as it was */
      }
    })
  }

  // with AI on for this app, new photos get the AI check for sideways shots
  useEffect(() => {
    if (!aiOn) return
    const todo = photos.filter((p) => !p.clip && !uprightSeen.current.has(p.id) && p.upright?.by !== 'you')
    if (!todo.length) return
    todo.forEach((p) => uprightSeen.current.add(p.id))
    uprightRun.current ??= new AbortController()
    const run = uprightRun.current
    setUpright((u) => ({ working: u.working + 1, error: '' }))
    checkUprightWithAI(todo, run.signal)
      .then((turns) => {
        if (run.signal.aborted) return
        for (const [id, q] of turns) {
          turn(id, (p) => (p.upright?.by === 'you' ? null : { ...turnOf(p), quarter: turnOf(p).quarter + q }), 'ai')
        }
        setUpright((u) => ({ ...u, working: u.working - 1 }))
      })
      // a failed check is quiet: the photos stay as the camera and the on-device check left them
      .catch(() => {
        if (run.signal.aborted) return
        setUpright((u) => ({ ...u, working: u.working - 1 }))
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, aiOn])

  function settleKind(by: KindBy) {
    kindByRef.current = by
    setKindBy(by)
  }

  function resetAnswers() {
    setVibe(null)
    touched.current = new Set()
    setAiFilled(new Set())
    settleKind('photos')
  }

  /** A change from the details screen: any answer the user edits becomes theirs. */
  function changeMoment(next: Moment) {
    const prev = momentRef.current
    const mine: AiField[] = []
    if (prev && next.who !== prev.who) mine.push('who')
    if (prev && next.highlight !== prev.highlight) mine.push('highlight')
    if (prev && next.places !== prev.places) mine.push('place')
    if (mine.length) {
      mine.forEach((f) => touched.current.add(f))
      setAiFilled((s) => new Set([...s].filter((f) => !mine.includes(f) && !(f === 'map' && mine.includes('place')))))
    }
    setMoment(next)
  }

  /**
   * Asks the AI for a first guess at the details. It never overrides an answer
   * the user gave, except the kind when they press "guess again" (force).
   * A place is only filled when the photos carried no location the app could name.
   */
  function askAI(kept: Photo[], found: Moment, force = false) {
    aiRun.current?.abort()
    setAi(AI_IDLE)
    if (!kept.length) return
    const run = new AbortController()
    aiRun.current = run
    void aiEnabled().then((on) => {
      setAiOn(on)
      if (on && !run.signal.aborted) runAI(kept, found, force, run)
    })
  }

  function runAI(kept: Photo[], found: Moment, force: boolean, run: AbortController) {
    setAi({ status: 'working', reason: '', error: '' })
    // with GPS the stops are named from map and photos; without, from the photos alone
    if (!touched.current.has('place')) {
      setMapWorking(true)
      namePlacesWithAI(found.places, kept, byId, run.signal)
        .then((named) => {
          if (run.signal.aborted) return
          const m = momentRef.current
          // only over the places read from the photos: a typed or AI-read venue stays
          if (!m || touched.current.has('place') || m.places !== found.places || !renamed(found.places, named)) return
          const next = { ...m, places: named }
          momentRef.current = next
          setMoment(next)
          setDetected((d) => (d === found ? { ...found, places: named } : d))
          setAiFilled((f) => new Set([...f, 'map']))
        })
        // quiet on failure: the offline names stand
        .catch(() => {})
        .finally(() => {
          if (!run.signal.aborted) setMapWorking(false)
        })
    }
    guessDetailsWithAI(kept, run.signal).then(
      (g) => {
        if (run.signal.aborted) return
        setAi({ status: 'done', reason: g.reason, error: '' })
        const m = momentRef.current
        if (!m) return
        const next = { ...m }
        const filled = new Set<AiField>()
        if (force || kindByRef.current !== 'you') {
          settleKind('ai')
          if (m.kind !== g.kind && !touched.current.has('highlight')) next.highlight = ''
          next.kind = g.kind
          next.label = g.label
        }
        const q = questionsFor(next)
        if (g.who && q.who.includes(g.who) && !touched.current.has('who')) {
          next.who = g.who
          filled.add('who')
        }
        // a free-text highlight fits any kind; a chip only fits its own kind
        if (g.highlight && !touched.current.has('highlight') && (next.kind === g.kind || !questionsFor({ ...next, kind: g.kind }).highlights.includes(g.highlight))) {
          next.highlight = g.highlight
          filled.add('highlight')
        }
        if (g.place && !touched.current.has('place') && !m.places.some((p) => p.name)) {
          next.places = [{ name: g.place, area: '', country: '', photoIds: found.places.flatMap((p) => p.photoIds), start: m.start, end: m.end }]
          filled.add('place')
        }
        setAiFilled(filled)
        setMoment(next)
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

  // everything lives in memory, so ask before a reload or a stray swipe throws it away
  const hasWork = photos.length > 0
  useEffect(() => {
    if (!hasWork) return
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [hasWork])

  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos])
  const title = moment ? momentTitle(moment) : ''
  const frames = useMemo(() => (edit && curation ? framesOf(edit.chapters, curation.score) : []), [edit, curation])

  // Each screen is a browser history entry, so the phone's own back gesture
  // and the back arrow in the header both go back one screen instead of
  // leaving the app.
  useEffect(() => {
    history.replaceState({ step: 'dump' }, '')
    const onPop = (e: PopStateEvent) => {
      const s = (e.state as { step?: Step } | null)?.step
      setStepNow(s && STEPS.includes(s) ? s : 'dump')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  function setStep(next: Step) {
    history.pushState({ step: next }, '')
    setStepNow(next)
  }
  const back = () => history.back()

  const home = () => {
    if (step === 'dump' || window.confirm('Start over? Your picks and details will be cleared.')) restart()
  }
  function restart() {
    photos.forEach((p) => {
      URL.revokeObjectURL(p.url)
      if (p.clip) URL.revokeObjectURL(p.clip.src)
      if (p.upright && p.upright.original !== p.url) URL.revokeObjectURL(p.upright.original)
    })
    uprightRun.current?.abort()
    uprightRun.current = null
    uprightSeen.current.clear()
    setUpright({ working: 0, error: '' })
    setPhotos([])
    setCuration(null)
    setDetected(null)
    setMoment(null)
    setEdit(null)
    aiRun.current?.abort()
    setAi(AI_IDLE)
    resetAnswers()
    // unwind the screens behind this one, so back from the first screen leaves cleanly
    const depth = STEPS.indexOf((history.state as { step?: Step } | null)?.step ?? 'dump')
    if (depth > 0) history.go(-depth)
    setStepNow('dump')
  }

  async function toDetails() {
    if (!curation) return
    const kept = curation.keptIds.map((id) => byId.get(id)).filter((p): p is Photo => !!p)
    // usually loaded already, from the moment located photos were added; if
    // it fails, the short built-in list still names the well-known places
    if (kept.some((p) => p.geo)) await loadPlaceNames().catch(() => {})
    const found = detectMoment(kept)
    setDetected(found)
    // keep answers already given if the user came back to swap a photo; a
    // kind the user picked stays, a guessed one is guessed again
    const keepKind = moment && kindBy === 'you'
    if (!keepKind) settleKind('photos')
    const next = moment ? { ...found, kind: keepKind ? moment.kind : found.kind, label: keepKind ? moment.label : '', name: moment.name, who: moment.who, highlight: moment.highlight, voice: moment.voice } : found
    // a place the user typed survives a trip back to swap photos
    if (moment && touched.current.has('place') && !found.places.some((p) => p.name)) next.places = moment.places
    setMoment(next)
    momentRef.current = next
    askAI(kept, found)
    setStep('details')
  }

  /** chapters being named from their photos; Arrange says so while it runs */
  const [naming, setNaming] = useState(false)
  /** how the AI read the set's photos, for its music; null until then or without AI */
  const [vibe, setVibe] = useState<Vibe | null>(null)
  const keptPhotos = () => (curation?.keptIds ?? []).map((id) => byId.get(id)).filter((p): p is Photo => !!p)
  const nameRun = useRef<AbortController | null>(null)
  /**
   * With AI on, each chapter gets a title and a sticker written from its own
   * photos. The names land on the chapters by id, so a reorder in the meantime
   * is kept; a chapter whose photos changed keeps the name it has.
   */
  function nameChapters(chapters: Chapter[], score: Record<string, number>, m: Moment) {
    nameRun.current?.abort()
    if (!aiOn || !chapters.length) return setNaming(false)
    const run = new AbortController()
    nameRun.current = run
    setNaming(true)
    nameChaptersWithAI(chapters, (c) => framePhotoOf(c, score), byId, m, run.signal).then(
      ({ chapters: named, vibe: read }) => {
        if (run.signal.aborted) return
        setNaming(false)
        setVibe(read)
        const byChapter = new Map(named.map((c) => [c.id, c]))
        // the music follows what the photos show, unless the user already chose
        const music = read && rankMusic(m, keptPhotos(), 1, read)[0]?.choice
        setEdit((e) =>
          e && {
            ...e,
            music: music && !e.musicPicked ? music : e.music,
            chapters: e.chapters.map((c) => {
              const n = byChapter.get(c.id)
              return n && n.photoIds.join() === c.photoIds.join() ? { ...c, title: n.title, tag: n.tag } : c
            }),
          },
        )
      },
      (e) => {
        if (run.signal.aborted) return
        setNaming(false)
        console.warn('Naming chapters with AI failed', aiErrorText(e))
      },
    )
  }

  function toChoose() {
    if (!curation || !moment) return
    const plan = buildPlan(photos, curation, moment)
    nameChapters(plan.chapters, curation.score, moment)
    const music = edit?.musicPicked ? edit.music : (rankMusic(moment, keptPhotos(), 1, vibe)[0]?.choice ?? { kind: 'none' })
    setEdit({ chapters: plan.chapters, slides: plan.slides, hero: plan.heroes[0], heroes: plan.heroes, square: false, apart: edit?.apart ?? [], music, musicPicked: edit?.musicPicked })
    setStep('choose')
  }

  if (step === 'dump' || !curation) {
    return (
      <Dump
        photos={photos}
        onPhotos={setPhotos}
        onHome={home}
        onNext={() => {
          if (photos.some((p) => p.geo)) loadPlaceNames().catch(() => {})
          setCuration(curate(photos))
          setMoment(null)
          resetAnswers()
          setStep('picks')
        }}
      />
    )
  }
  if (step === 'picks' || !moment || !detected) {
    return (
      <Picks
        photos={photos}
        curation={curation}
        checking={upright.working > 0}
        onChange={setCuration}
        onNext={toDetails}
        onBack={back}
        onHome={home}
      />
    )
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
        aiOn={aiOn}
        aiFilled={aiFilled}
        aiWaiting={
          new Set<AiField>([
            ...(ai.status === 'working' ? (['who', 'highlight', 'place'] as AiField[]).filter((f) => !touched.current.has(f) && (f !== 'place' || !detected.places.some((p) => p.name))) : []),
            ...(mapWorking && !touched.current.has('place') ? (['map'] as AiField[]) : []),
          ])
        }
        onChange={changeMoment}
        onPickKind={(kind: Kind) => {
          settleKind('you')
          changeMoment({ ...moment, kind, label: '', highlight: moment.kind === kind ? moment.highlight : '' })
        }}
        onAskAI={() => askAI(kept, detected, true)}
        onNext={toChoose}
        onBack={back}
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
        onBack={back}
        onPick={(f) => {
          setFormat(f)
          setStep('arrange')
        }}
      />
    )
  }
  if (step === 'arrange') {
    return <Arrange format={format} edit={edit} title={title} frames={frames} naming={naming} byId={byId} heroes={edit.heroes} moment={moment} vibe={vibe} onEdit={setEdit} onNext={() => setStep('finish')} onBack={back} onHome={home} />
  }
  return (
    <Finish
      format={format}
      edit={edit}
      moment={moment}
      title={title}
      frames={frames}
      byId={byId}
      aiOn={aiOn}
      naming={naming}
      onBack={back}
      onRestart={restart}
      onHome={home}
    />
  )
}
