import { useEffect, useRef, useState, type ReactNode } from 'react'
import { APP_NAME } from './brand'
import type { Photo } from './types'
import { frame, objectPosition } from './lib/frame'
import { drawCollage, type Collage } from './lib/collage'
import { loadImage } from './lib/render'

export const Check = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#17131c" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12l5 5L20 7" />
  </svg>
)
export const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)

/**
 * The frame of every screen. With `onBack`, the header leads with a back
 * button at the top left, where phone users look for it; the brand shrinks to
 * its mark so the step pill still fits on a small phone.
 */
export function Shell(props: { step: number; label: string; onHome: () => void; onBack?: () => void; footer?: ReactNode; children: ReactNode }) {
  const [first, ...rest] = APP_NAME.split(' ')
  const typing = useTyping()
  return (
    <div className={`app${typing ? ' typing' : ''}`}>
      <header className="topbar">
        <div className="row" style={{ gap: 6, flex: 'none' }}>
          {props.onBack && (
            <button className="back" onClick={props.onBack} aria-label="Back to the previous step">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
              Back
            </button>
          )}
          <button className="brand" onClick={props.onHome} aria-label={`${APP_NAME}, start over`}>
            <span className="brand-mark" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="#17131c">
                <path d="M12 2l2.600 7.400L22 12l-7.400 2.600L12 22l-2.600-7.400L2 12l7.400-2.600z" />
              </svg>
            </span>
            {!props.onBack && (
              <span>
                {first.toLowerCase()} {rest.length > 0 && <em>{rest.join(' ').toLowerCase()}</em>}
              </span>
            )}
          </button>
        </div>
        <span className="pill">
          {props.step}/6 · {props.label}
        </span>
      </header>
      <main className="main">{props.children}</main>
      {props.footer && <footer className="footer">{props.footer}</footer>}
    </div>
  )
}

/** True while a text field has focus on a touch screen, which is when the on-screen keyboard is up. */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    if (!window.matchMedia?.('(hover: none)').matches) return
    const isText = (t: EventTarget | null) =>
      t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(t.type))
    const on = (e: FocusEvent) => isText(e.target) && setTyping(true)
    const off = (e: FocusEvent) => isText(e.target) && !isText(e.relatedTarget) && setTyping(false)
    document.addEventListener('focusin', on)
    document.addEventListener('focusout', off)
    return () => {
      document.removeEventListener('focusin', on)
      document.removeEventListener('focusout', off)
    }
  }, [])
  return typing
}

export function Cta(props: { onClick: () => void; children: ReactNode; disabled?: boolean; done?: boolean; arrow?: boolean }) {
  return (
    <button className={`cta${props.done ? ' done' : ''}`} onClick={props.onClick} disabled={props.disabled}>
      {props.children}
      {props.arrow !== false && !props.done && <Arrow />}
    </button>
  )
}

export function Chip(props: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button className={`chip${props.on ? ' on' : ''}`} aria-pressed={props.on} onClick={props.onClick}>
      {props.on && <Check />}
      {props.children}
    </button>
  )
}

export function Seg<T extends string>(props: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={props.label} style={{ gridTemplateColumns: `repeat(${props.options.length}, minmax(0, 1fr))` }}>
      {props.options.map(([v, text]) => (
        <button key={v} className={v === props.value ? 'on' : ''} aria-pressed={v === props.value} onClick={() => props.onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Thumb(props: { photo: Photo; on?: boolean; off?: boolean; badge?: string; onClick?: () => void; label?: string; ratio?: string }) {
  const body = (
    <>
      <Framed photo={props.photo} aspect={ratioOf(props.ratio)} alt={props.onClick ? '' : props.photo.name} />
      {props.on && (
        <span className="tick">
          <Check />
        </span>
      )}
      {props.badge && <span className="badge">{props.badge}</span>}
      {props.photo.clip && <ClipMark seconds={props.photo.clip.length} />}
    </>
  )
  const style = props.ratio ? { aspectRatio: props.ratio } : undefined
  const cls = `thumb${props.off ? ' off' : ''}`
  return props.onClick ? (
    <button className={cls} style={style} onClick={props.onClick} aria-pressed={!!props.on} aria-label={props.label ?? props.photo.name}>
      {body}
    </button>
  ) : (
    <div className={cls} style={style}>
      {body}
    </div>
  )
}

/** Marks a clip in a grid: a play sign and how long its stretch runs. */
export function ClipMark(props: { seconds: number }) {
  return (
    <span className="clipmark" aria-label={`Video clip, ${Math.round(props.seconds)} seconds`}>
      <svg width="8" height="8" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M7 4l13 8-13 8z" />
      </svg>
      {Math.round(props.seconds)}s
    </span>
  )
}

function ratioOf(ratio: string | undefined): number {
  const [w, h] = (ratio ?? '1 / 1').split('/').map((v) => parseFloat(v))
  return w > 0 && h > 0 ? w / h : 1
}

/**
 * A photo inside a box of `aspect`, framed the way the export frames it:
 * cropped around the subject, or with `allowFit`, shown whole on a soft fill.
 * The box itself sets the size; this fills it.
 */
export function Framed(props: { photo: Photo; aspect: number; allowFit?: boolean; alt?: string }) {
  const f = frame(props.photo, props.aspect, { allowFit: props.allowFit })
  if (f.mode === 'cover') return <img src={props.photo.thumb} alt={props.alt ?? ''} style={{ objectPosition: objectPosition(f) }} />
  return (
    <span className="framed">
      <img className="fill" src={props.photo.thumb} alt="" aria-hidden="true" />
      <img className="whole" src={props.photo.thumb} alt={props.alt ?? ''} />
    </span>
  )
}

/** The carousel collage drawn from thumbnails: the whole strip, or one slide of it. */
export function CollageView(props: { collage: Collage; byId: Map<string, Photo>; title: string; height: number; slide?: number; cuts?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const c = props.collage
  const one = props.slide !== undefined
  const fullW = (one ? 1 : c.slides) * c.slideW
  const scale = props.height / c.slideH
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const key = c.tiles.map((t) => `${t.id}:${Math.round(t.x)}:${Math.round(t.w)}:${Math.round(t.h)}`).join('|') + c.slideH
  useEffect(() => {
    let alive = true
    const canvas = ref.current
    if (!canvas) return
    void Promise.all(c.tiles.map((t) => loadImage(props.byId.get(t.id)!.thumb).then((img) => [t.id, img] as const))).then((pairs) => {
      if (!alive) return
      const ctx = canvas.getContext('2d')!
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const from = one ? props.slide! * c.slideW : 0
      drawCollage(ctx, c, new Map(pairs), { title: props.title, scale: scale * dpr, fromX: from, width: fullW })
      if (props.cuts && !one) {
        ctx.save()
        ctx.strokeStyle = '#17131c'
        ctx.setLineDash([4 * dpr, 4 * dpr])
        ctx.lineWidth = 1.5 * dpr
        for (let k = 1; k < c.slides; k++) {
          const x = Math.round(k * c.slideW * scale * dpr) + 0.5
          ctx.beginPath()
          ctx.moveTo(x, 0)
          ctx.lineTo(x, canvas.height)
          ctx.stroke()
        }
        ctx.restore()
      }
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, props.title, props.slide, props.cuts, props.height])
  return (
    <canvas
      ref={ref}
      width={Math.round(fullW * scale * dpr)}
      height={Math.round(props.height * dpr)}
      style={{ display: 'block', width: Math.round(fullW * scale), height: props.height }}
      role="img"
      aria-label={one ? `Seamless carousel, slide ${props.slide! + 1}` : `Seamless carousel collage across ${c.slides} slides`}
    />
  )
}

/** Shown wherever the app is waiting on AI, so nothing sits blank or stale without saying so. */
export function AiWait(props: { children: ReactNode }) {
  return (
    <span className="ai-wait" role="status" aria-live="polite">
      {props.children}
    </span>
  )
}
