import type { ReactNode } from 'react'
import { APP_NAME } from './brand'
import type { Photo } from './types'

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

export function Shell(props: { step: number; label: string; onHome: () => void; footer?: ReactNode; children: ReactNode }) {
  const [first, ...rest] = APP_NAME.split(' ')
  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={props.onHome} aria-label={`${APP_NAME}, start over`}>
          <span className="brand-mark" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="#17131c">
              <path d="M12 2l2.600 7.400L22 12l-7.400 2.600L12 22l-2.600-7.400L2 12l7.400-2.600z" />
            </svg>
          </span>
          <span>
            {first.toLowerCase()} {rest.length > 0 && <em>{rest.join(' ').toLowerCase()}</em>}
          </span>
        </button>
        <span className="pill">
          {props.step}/6 · {props.label}
        </span>
      </header>
      <main className="main">{props.children}</main>
      {props.footer && <footer className="footer">{props.footer}</footer>}
    </div>
  )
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
      <img src={props.photo.thumb} alt={props.onClick ? '' : props.photo.name} />
      {props.on && (
        <span className="tick">
          <Check />
        </span>
      )}
      {props.badge && <span className="badge">{props.badge}</span>}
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
