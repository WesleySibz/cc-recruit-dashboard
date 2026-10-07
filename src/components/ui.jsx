import { useEffect, useRef, useState, createContext, useContext, useCallback } from 'react'
import { HELP } from '../help.js'
import { stageLabel } from '../lib.js'
import { isDemo } from '../api.js'

const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  users: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M22 19v-1a4 4 0 0 0-3-3.87M16 3.13a3.5 3.5 0 0 1 0 6.75',
  briefcase: 'M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18',
  shield: 'M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6zM9 12l2 2 4-4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1',
  plus: 'M12 5v14M5 12h14',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'M20 6 9 17l-5-5',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 16v-4M12 8h.01',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15',
  back: 'M15 18l-6-6 6-6',
  menu: 'M3 6h18M3 12h18M3 18h18',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  id: 'M3 5h18v14H3zM7 15c.5-1.5 1.7-2 2.5-2s2 .5 2.5 2M9.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M14 9h4M14 13h4',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  book: 'M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z',
  note: 'M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h6',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  wallet: 'M3 7h18v13H3zM3 7l3-4h12l3 4M16 13h2',
  chart: 'M3 3v18h18M7 15v3M11 11v7M15 7v11M19 13v5',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  server: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h.01M7 17h.01M11 7h6M11 17h6',
  sync: 'M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2M18 2v4h-4M6 22v-4h4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8',
}
export function Icon({ name, ...rest }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  )
}

export const StageBadge = ({ stage }) => <span className={`badge stage-${stage}`}>{stageLabel(stage)}</span>

const LEVEL_ICON = { critical: 'alert', serious: 'alert', warning: 'info', good: 'check' }
export const LevelBadge = ({ level, children }) => (
  <span className={`badge ${level}`}><Icon name={LEVEL_ICON[level] || 'info'} />{children}</span>
)

export function Stars({ value = 0, onChange }) {
  const v = Number(value) || 0
  return (
    <span className="stars" aria-label={`${v} of 5`}>
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button key={n} type="button" className="btn ghost sm" style={{ padding: '0 2px', minHeight: 0, color: 'inherit' }}
            onClick={() => onChange(n === v ? 0 : n)} aria-label={`${n} star${n > 1 ? 's' : ''}`}>
            <span className={n <= v ? '' : 'off'}>★</span>
          </button>
        ) : <span key={n} className={n <= v ? '' : 'off'}>★</span>
      )}
    </span>
  )
}

export function Progress({ done, total, failed }) {
  return (
    <span className="row" style={{ gap: 8 }} title={`${done} of ${total} checks done${failed ? `, ${failed} problem` : ''}`}>
      <span className={`progress ${failed ? 'has-fail' : ''}`}><i style={{ width: `${(done / total) * 100}%` }} /></span>
      <span className="small muted">{done}/{total}</span>
    </span>
  )
}

/** Single-series horizontal bar chart. Values labelled at the bar tip; hover shows a tooltip via title. */
export function Bars({ data, onPick, unit = '' }) {
  const [open, setOpen] = useState(null)
  const max = Math.max(1, ...data.map((d) => d.value))
  const total = data.reduce((a, d) => a + d.value, 0)
  if (!data.length) return <div className="empty small">No data yet</div>
  return (
    <div className="bars" role="table">
      {data.map((d) => (
        <button type="button" className="bar-row" role="row" key={d.label} title={`${d.label}: ${d.value}`}
          onClick={() => (onPick ? onPick(d) : setOpen(d))} aria-label={`${d.label}: ${d.value}${unit}. Tap for details`}>
          <span role="cell" className="small bar-label">{d.label}</span>
          <span role="cell" className="bar-track"><span className="bar-fill" style={{ width: `${(d.value / max) * 100}%`, display: 'block' }} /></span>
          <span role="cell" className="bar-val">{d.value}</span>
        </button>
      ))}
      {open && (
        <Sheet title={open.label} onClose={() => setOpen(null)}>
          <p style={{ margin: 0, fontSize: '1.6rem', fontWeight: 650 }}>{open.value}{unit}</p>
          <p className="small muted" style={{ margin: 0 }}>{total ? Math.round((open.value / total) * 100) : 0}% of {total}{unit}</p>
        </Sheet>
      )}
    </div>
  )
}

/** Details panel: slides up from the bottom on phones, a small centred card on computers. */
export function Sheet({ title, onClose, children, actions }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grab" aria-hidden="true" />
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <h3 className="sheet-title">{title}</h3>
          <button className="btn ghost sm icon" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {actions && <div className="row" style={{ gap: 8, marginTop: 14 }}>{actions}</div>}
      </div>
    </div>
  )
}

/** Shows up to `lines` lines; if the text is longer a “more” link opens it in place. */
export function Clamp({ children, lines = 2, className = '' }) {
  const ref = useRef()
  const [over, setOver] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setOver(el.scrollHeight > el.clientHeight + 2)
    check()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [children])
  return (
    <span className={`clamp-wrap ${className}`}>
      <span ref={ref} className="clamp" style={open ? undefined : { WebkitLineClamp: lines }}>{children}</span>
      {(over || open) && (
        <button type="button" className="more-link" onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>{open ? 'less' : 'more'}</button>
      )}
    </span>
  )
}

/** A small ? that explains a section in plain words. */
export function HelpTip({ topic }) {
  const [open, setOpen] = useState(false)
  const h = HELP[topic]
  if (!h) return null
  return (
    <>
      <button type="button" className="help-tip" aria-label={`What is “${h.title}”?`} onClick={(e) => { e.stopPropagation(); setOpen(true) }}>?</button>
      {open && <Sheet title={h.title} onClose={() => setOpen(false)}>{h.text.split('\n').map((t, i) => <p key={i} style={{ margin: '0 0 8px' }}>{t}</p>)}</Sheet>}
    </>
  )
}

export function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

const ToastCtx = createContext(() => {})
/** toast('Saved') or toast('Note deleted', { action: { label: 'Undo', onClick } }) */
export function ToastProvider({ children }) {
  const [t, setT] = useState(null)
  const timer = useRef()
  const show = useCallback((msg, opts = {}) => {
    clearTimeout(timer.current)
    setT({ msg, action: opts.action })
    timer.current = setTimeout(() => setT(null), opts.action ? 7000 : 2600)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && (
        <div className="toast" role="status" aria-live="polite">
          <span>{t.msg}</span>
          {t.action && <button className="toast-action" onClick={() => { clearTimeout(timer.current); setT(null); t.action.onClick() }}>{t.action.label}</button>}
        </div>
      )}
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

/** Hash routing (#/candidates/12) so the static build needs no server rewrite rules. */
export function useRoute() {
  // '#/settings#retention' → ['settings']; the part after the second # names a card to scroll to.
  const read = () => (window.location.hash.replace(/^#\/?/, '') || 'overview').split(/[?#]/)[0].split('/')
  const [parts, setParts] = useState(read)
  useEffect(() => {
    const f = () => { setParts(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return parts
}
export const go = (path) => { window.location.hash = `#/${path}` }

/**
 * Confirmation for destructive actions. With `needPassword` the user re-enters their
 * password; the server checks it again (body.confirm_password), so this is not just UI.
 */
export function ConfirmModal({ title, children, confirmLabel = 'Confirm', typeToConfirm, needPassword, onConfirm, onClose }) {
  const [pw, setPw] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ready = (!needPassword || pw || isDemo()) && (!typeToConfirm || typed === typeToConfirm)
  const go = async () => {
    setBusy(true); setErr('')
    try { await onConfirm(pw) } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title={title} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" style={{ background: 'var(--critical)', borderColor: 'var(--critical)', color: '#fff' }} disabled={!ready || busy} onClick={go}>{busy ? 'Working…' : confirmLabel}</button></>}>
      {children}
      {typeToConfirm && <label className="field">Type {typeToConfirm} to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>}
      {needPassword && (
        <label className="field">Your password
          <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ready && go()} />
          <span className="hint">{isDemo() ? 'Demo mode: any password works.' : 'Asked again because this cannot be undone.'}</span>
        </label>
      )}
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}
