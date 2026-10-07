import { useEffect, useLayoutEffect, useState } from 'react'
import { TOUR } from '../help.js'

const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }

/** First-visit walkthrough: spotlights one part of the screen at a time. Skips anything not on screen (e.g. the menu on phones). */
export default function Tour() {
  const [on, setOn] = useState(() => { try { return !localStorage.getItem('cc-tour-done') } catch { return false } })
  const [i, setI] = useState(0)
  const [rect, setRect] = useState(null)
  const steps = on ? TOUR.filter((s) => visible(document.querySelector(s.target))) : []
  const step = steps[i]

  useEffect(() => { const f = () => { setI(0); setOn(true) }; window.addEventListener('cc-tour', f); return () => window.removeEventListener('cc-tour', f) }, [])
  useLayoutEffect(() => {
    if (!step) return
    const el = document.querySelector(step.target)
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const place = () => setRect(el.getBoundingClientRect())
    const t = setTimeout(place, 350); place()
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true)
    return () => { clearTimeout(t); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [step?.target, i])

  const finish = () => { try { localStorage.setItem('cc-tour-done', '1') } catch { /* ignore */ } setOn(false); setI(0) }
  if (!on || !step || !rect) return null
  const below = rect.bottom + 220 < window.innerHeight
  const top = below ? rect.bottom + 12 : Math.max(12, rect.top - 12 - 200)
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - Math.min(340, window.innerWidth - 24) - 12)
  return (
    <>
      <div className="tour-spot" style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 }} />
      <div className="tour-card" role="dialog" aria-label="Guided tour" style={{ top, left }}>
        <span className="small muted">{i + 1} of {steps.length}</span>
        <h3>{step.title}</h3>
        <p style={{ margin: 0 }}>{step.text}</p>
        <div className="row" style={{ gap: 8, marginTop: 4 }}>
          <button className="btn ghost sm" onClick={finish}>Skip tour</button>
          <span style={{ marginLeft: 'auto' }} />
          {i > 0 && <button className="btn sm" onClick={() => setI(i - 1)}>Back</button>}
          {i < steps.length - 1 ? <button className="btn sm primary" onClick={() => setI(i + 1)}>Next</button> : <button className="btn sm primary" onClick={finish}>Done</button>}
        </div>
      </div>
    </>
  )
}
