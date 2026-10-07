import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import { verseFor } from '../bible.js'
import { calendarItems, isoDate, fmtDate, EVENT_KINDS } from '../lib.js'
import { Icon, Modal, Sheet, HelpTip, useToast, go } from './ui.jsx'

// ---------------------------------------------------------------- the bento desk
// Widths are stored in twelfths of the desk (w12), so a layout looks the same on a laptop,
// a 32" monitor or a TV; tablets use 6 columns and phones stack everything in one.
export const WIDGETS = {
  calendar: { label: 'Calendar', icon: 'calendar', min: [4, 2] },
  verse: { label: 'Daily verse (KJV)', icon: 'book', min: [3, 1] },
  notebook: { label: 'Notebook', icon: 'note', min: [3, 2] },
}
export const DEFAULT_DESK = [
  { id: 'calendar', type: 'calendar', w12: 6, h: 3 },
  { id: 'verse', type: 'verse', w12: 6, h: 1 },
  { id: 'notebook', type: 'notebook', w12: 6, h: 2 },
]
const GAP = 16
const HOLD_MS = 1500 // hover this long before a widget can be picked up
const w12Of = (w) => Math.max(1, Math.min(12, w.w12 ?? (w.w ?? 2) * 3)) // older layouts used 4 columns

/** Columns and row height for the current screen: phone → tablet → laptop → big monitor / TV. */
function useDeskSize() {
  const get = () => {
    const vw = window.innerWidth
    return { cols: vw < 640 ? 1 : vw < 1100 ? 6 : 12, row: vw < 1100 ? 120 : vw < 1800 ? 130 : vw < 2400 ? 150 : 180 }
  }
  const [s, setS] = useState(get)
  useEffect(() => { const f = () => setS(get()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])
  return s
}

export default function Desk() {
  const d = useData()
  const desk = (d.prefs.desk || DEFAULT_DESK).map((w) => ({ ...w, w12: w12Of(w) }))
  const [editing, setEditing] = useState(false)
  const [armed, setArmed] = useState(null)     // widget highlighted after the 1.5 s hover
  const [dragIdx, setDragIdx] = useState(null)
  const [overIdx, setOverIdx] = useState(null)
  const [expanded, setExpanded] = useState(null)
  const toast = useToast()
  const timer = useRef()
  const grid = useRef()
  const { cols, row } = useDeskSize()
  const save = (next) => d.savePrefs({ desk: next })
  const span = (w12) => (cols === 12 ? w12 : cols === 6 ? Math.max(3, Math.min(6, Math.round(w12 / 2))) : 1)

  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { if (!editing) { setArmed(null); clearTimeout(timer.current) } }, [editing])

  // Hover-to-pick-up: nothing happens until the pointer rests on a widget for 1.5 seconds.
  const enter = (id) => {
    if (!editing || dragIdx !== null) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setArmed(id), HOLD_MS)
  }
  const leave = (id) => {
    clearTimeout(timer.current)
    if (dragIdx === null && armed === id) setArmed(null)
  }

  const startResize = (e, idx) => {
    e.preventDefault()
    const w0 = desk[idx].w12, h0 = desk[idx].h, x0 = e.clientX, y0 = e.clientY
    const colW = (grid.current.clientWidth - GAP * (cols - 1)) / cols
    const per = cols === 12 ? 1 : 2 // on 6 columns each column is two twelfths
    const [minW, minH] = WIDGETS[desk[idx].type].min
    let latest = desk
    const move = (ev) => {
      const w12 = Math.max(minW, Math.min(12, w0 + Math.round((ev.clientX - x0) / (colW + GAP)) * per))
      const h = Math.max(minH, Math.min(6, Math.round(h0 + (ev.clientY - y0) / (row + GAP))))
      latest = desk.map((x, i) => (i === idx ? { ...x, w12, h } : x))
      d.setPrefsLocal({ desk: latest })
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); save(latest) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const moveTo = (from, to) => {
    if (from === null || from === to || to < 0 || to >= desk.length) return
    const next = [...desk]; const [w] = next.splice(from, 1); next.splice(to, 0, w); save(next)
  }
  const resizeBy = (idx, dw, dh) => {
    const [minW, minH] = WIDGETS[desk[idx].type].min
    save(desk.map((x, i) => (i === idx ? { ...x, w12: Math.max(minW, Math.min(12, x.w12 + dw)), h: Math.max(minH, Math.min(6, x.h + dh)) } : x)))
  }
  const missing = Object.keys(WIDGETS).filter((t) => !desk.some((x) => x.type === t))

  return (
    <section className="desk-wrap">
      <div className="spread" style={{ marginBottom: 10 }}>
        <h2>My desk<HelpTip topic="desk" /></h2>
        <div className="row" style={{ gap: 6 }}>
          {editing && missing.map((t) => (
            <button key={t} className="btn sm" onClick={() => save([...desk, { id: t, type: t, w12: 6, h: WIDGETS[t].min[1] }])}><Icon name="plus" />{WIDGETS[t].label}</button>
          ))}
          {editing && <button className="btn sm ghost" onClick={() => save(DEFAULT_DESK)}>Reset layout</button>}
          <button className={`btn sm ${editing ? 'primary' : ''}`} onClick={() => setEditing(!editing)} title={editing ? 'Lock the layout' : 'Unlock to move and resize widgets'}>
            {editing ? 'Done' : 'Arrange'}
          </button>
        </div>
      </div>
      {editing && (
        <p className="small muted" style={{ margin: '0 0 10px' }}>
          Rest the mouse on a widget for 1.5 seconds. It lights up, then you can drag it by its title or resize it from the corner (◢).
          The arrow buttons work too, and on a phone or tablet. Your layout follows you to every screen.
        </p>
      )}
      {desk.length === 0 && <div className="card card-pad empty small">Your desk is empty. Click <b>Arrange</b> to add widgets.</div>}
      <div className="bento" ref={grid} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: cols === 1 ? 'auto' : row }}>
        {desk.map((w, i) => {
          const W = WIDGETS[w.type]
          if (!W) return null
          const isArmed = editing && armed === w.id
          return (
            <div key={w.id}
              className={`card widget ${editing ? 'editing' : ''} ${isArmed ? 'armed' : ''} ${dragIdx === i ? 'dragging' : ''} ${overIdx === i && dragIdx !== i ? 'drop-target' : ''}`}
              style={{ gridColumn: `span ${span(w.w12)}`, gridRow: cols === 1 ? 'auto' : `span ${w.h}`, minHeight: cols === 1 ? w.h * row : undefined }}
              onPointerEnter={(e) => e.pointerType === 'mouse' && enter(w.id)} onPointerLeave={() => leave(w.id)}
              onDragOver={(e) => { if (dragIdx !== null) { e.preventDefault(); setOverIdx(i) } }}
              onDrop={() => { moveTo(dragIdx, i); setDragIdx(null); setOverIdx(null) }}>
              <div className="widget-head" draggable={isArmed}
                onDragStart={(e) => { setDragIdx(i); e.dataTransfer.effectAllowed = 'move' }}
                onDragEnd={() => { setDragIdx(null); setOverIdx(null); setArmed(null) }}>
                <span className="row" style={{ gap: 6 }}>{isArmed && <span className="grip" aria-hidden="true">⠿</span>}<Icon name={W.icon} width="16" height="16" /><b>{W.label}</b></span>
                {!editing && <button className="btn ghost sm icon widget-expand" title="Open full size" aria-label={`Open ${W.label} full size`} onClick={() => setExpanded(w)}>⤢</button>}
                {editing && (
                  <span className="row widget-tools" style={{ gap: 2 }}>
                    <button className="btn ghost sm icon" title="Move earlier" onClick={() => moveTo(i, i - 1)}>↑</button>
                    <button className="btn ghost sm icon" title="Move later" onClick={() => moveTo(i, i + 1)}>↓</button>
                    <button className="btn ghost sm icon" title="Narrower" onClick={() => resizeBy(i, cols === 12 ? -1 : -2, 0)}>−</button>
                    <button className="btn ghost sm icon" title="Wider" onClick={() => resizeBy(i, cols === 12 ? 1 : 2, 0)}>+</button>
                    <button className="btn ghost sm icon" title="Shorter" onClick={() => resizeBy(i, 0, -1)}>▴</button>
                    <button className="btn ghost sm icon" title="Taller" onClick={() => resizeBy(i, 0, 1)}>▾</button>
                    <button className="btn ghost sm icon danger" title="Remove" onClick={() => { const prev = desk; save(desk.filter((_, j) => j !== i)); toast(`${W.label} removed`, { action: { label: 'Undo', onClick: () => save(prev) } }) }}>✕</button>
                  </span>
                )}
              </div>
              {isArmed && <span className="armed-hint">Drag the title to move</span>}
              <div className="widget-body">
                {w.type === 'verse' && <VerseWidget compact={w.h <= 1} />}
                {w.type === 'calendar' && <CalendarWidget size={{ ...w, wide: cols === 12 && w.w12 >= 8, grid: cols === 1 || w.w12 >= 4 }} />}
                {w.type === 'notebook' && <NotebookWidget />}
              </div>
              {isArmed && cols > 1 && <span className="resize-handle" onPointerDown={(e) => startResize(e, i)} title="Drag to resize">◢</span>}
            </div>
          )
        })}
      </div>
      {expanded && (
        <Modal title={WIDGETS[expanded.type].label} onClose={() => setExpanded(null)}>
          {expanded.type === 'verse' && <VerseWidget />}
          {expanded.type === 'calendar' && <CalendarWidget size={{ ...expanded, h: 6, wide: window.innerWidth >= 900, grid: true }} />}
          {expanded.type === 'notebook' && <NotebookWidget />}
        </Modal>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- daily verse
export function VerseWidget({ compact }) {
  const d = useData()
  const [offset, setOffset] = useState(0)
  const date = new Date(); date.setDate(date.getDate() + offset)
  const v = verseFor(date, { birthday: d.prefs.birthday, payRule: d.schedule?.pay_day_rule })
  return (
    <div className="verse">
      <div className="spread">
        <span className="verse-reason">{offset === 0 ? v.reason : `${fmtDate(date.toISOString())} · ${v.reason}`}</span>
        <span className="row" style={{ gap: 2 }}>
          <button className="btn ghost sm icon" aria-label="Previous day" onClick={() => setOffset(offset - 1)}>‹</button>
          {offset !== 0 && <button className="btn ghost sm" onClick={() => setOffset(0)}>Today</button>}
          <button className="btn ghost sm icon" aria-label="Next day" onClick={() => setOffset(offset + 1)}>›</button>
        </span>
      </div>
      <blockquote className={compact ? 'compact' : ''}>{v.text}</blockquote>
      <cite>{v.ref} (KJV)</cite>
    </div>
  )
}

/** Small card fixed to the bottom-right corner. Can be minimised or turned off in Settings. */
export function VerseCorner() {
  const d = useData()
  // On phones it starts as a small button so it never covers the page.
  const state = d.prefs.verseCorner || (window.innerWidth < 820 ? 'min' : 'open')
  if (state === 'off') return null
  const v = verseFor(new Date(), { birthday: d.prefs.birthday, payRule: d.schedule?.pay_day_rule })
  if (state === 'min') {
    return <button className="verse-pill no-print" onClick={() => d.savePrefs({ verseCorner: 'open' })} title={`${v.ref}: open today’s verse`}><Icon name="book" width="16" height="16" />{v.ref}</button>
  }
  return (
    <aside className="verse-corner no-print" aria-label="Verse of the day">
      <div className="spread">
        <span className="verse-reason"><Icon name="book" width="14" height="14" /> {v.reason}</span>
        <button className="btn ghost sm icon" aria-label="Minimise" onClick={() => d.savePrefs({ verseCorner: 'min' })}>—</button>
      </div>
      <blockquote>{v.text}</blockquote>
      <cite>{v.ref} (KJV)</cite>
    </aside>
  )
}

// ---------------------------------------------------------------- calendar (mini)
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
/** Default start for a new meeting: the next full hour today. */
export const nextHour = () => { const t = new Date(); t.setHours(t.getHours() + 1, 0, 0, 0); return `${isoDate(t)}T${String(t.getHours()).padStart(2, '0')}:00` }
export function monthGrid(year, month) {
  const first = new Date(year, month, 1)
  const start = new Date(year, month, 1 - ((first.getDay() + 6) % 7)) // weeks start Monday
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
}

export function CalendarWidget({ size }) {
  const d = useData()
  const [view, setView] = useState(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1) })
  const [adding, setAdding] = useState(null)
  const [daySheet, setDaySheet] = useState(null)
  const [now, setNow] = useState(new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t) }, [])
  const days = monthGrid(view.getFullYear(), view.getMonth())
  const items = useMemo(() => calendarItems(d, days[0], days[41]), [d, view])
  const byDay = useMemo(() => { const m = {}; for (const it of items) (m[it.date] ||= []).push(it); return m }, [items])
  const today = isoDate(now)
  const upcoming = calendarItems(d, now, new Date(now.getFullYear(), now.getMonth() + 2, 0)).filter((x) => x.date > today || (x.date === today && (!x.time || x.time >= now.toTimeString().slice(0, 5)))).slice(0, size.wide ? size.h * 3 : size.h >= 3 ? 6 : 3)
  const showGrid = size.grid

  return (
    <div className={`mini-cal ${showGrid ? 'with-grid' : ''} ${size.wide ? 'wide' : ''}`}>
      {showGrid && (
        <div>
          <div className="spread" style={{ marginBottom: 6 }}>
            <button className="btn ghost sm icon" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))} aria-label="Previous month">‹</button>
            <b className="small">{view.toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}</b>
            <button className="btn ghost sm icon" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))} aria-label="Next month">›</button>
          </div>
          <div className="cal-grid mini">
            {DOW.map((x, i) => <span key={i} className="dow">{x}</span>)}
            {days.map((day) => {
              const key = isoDate(day), its = byDay[key] || []
              return (
                <button key={key} className={`cal-day ${day.getMonth() !== view.getMonth() ? 'other' : ''} ${key === today ? 'today' : ''} ${its.some((x) => x.kind === 'holiday') ? 'holiday' : ''}`}
                  title={its.map((x) => (x.time ? `${x.time} ` : '') + x.title).join('\n')} onClick={() => setDaySheet(key)}>
                  {day.getDate()}{its.length > 0 && <i className={`dot ${its[0].kind}`} />}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div className="agenda">
        <div className="spread"><span className="small muted">{now.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })} · {now.toTimeString().slice(0, 5)}</span></div>
        {upcoming.length === 0 && <p className="small muted" style={{ margin: '6px 0' }}>Nothing coming up.</p>}
        {upcoming.map((x, i) => (
          <button key={i} className="agenda-item" onClick={() => (x.event ? setAdding(x.event) : x.link && go(x.link))}>
            <span className={`kind-bar ${x.kind}`} />
            <span className="grow"><b>{x.title}</b><span className="small muted">{x.date === today ? 'Today' : fmtDate(x.date)}{x.time ? ` · ${x.time}` : ''}</span></span>
          </button>
        ))}
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          <button className="btn sm primary" onClick={() => setAdding({ starts_at: nextHour() })}><Icon name="plus" />Meeting</button>
          <button className="btn sm" onClick={() => go('calendar')}>Open calendar</button>
        </div>
      </div>
      {adding && <EventForm ev={adding} onClose={() => setAdding(null)} />}
      {daySheet && (
        <Sheet title={daySheet === today ? 'Today' : fmtDate(daySheet)} onClose={() => setDaySheet(null)}
          actions={<button className="btn primary" onClick={() => { setAdding({ starts_at: `${daySheet}T${daySheet === today ? nextHour().slice(11) : '09:00'}` }); setDaySheet(null) }}><Icon name="plus" />Add meeting</button>}>
          {(byDay[daySheet] || []).length === 0 && <p className="muted" style={{ margin: 0 }}>Nothing on this day.</p>}
          {(byDay[daySheet] || []).map((x, i) => (
            <button key={i} className="agenda-item" onClick={() => { setDaySheet(null); x.event ? setAdding(x.event) : x.link && go(x.link) }}>
              <span className={`kind-bar ${x.kind}`} /><span className="grow"><b>{x.title}</b><span className="small muted">{x.time ? `${x.time}${x.end ? `–${x.end}` : ''}` : 'All day'}{x.event?.location ? ` · ${x.event.location}` : ''}</span></span>
            </button>
          ))}
        </Sheet>
      )}
    </div>
  )
}

export function EventForm({ ev, onClose }) {
  const d = useData()
  const toast = useToast()
  const [f, setF] = useState(() => ({
    title: '', kind: 'meeting', location: '', notes: '', all_day: 0, ...ev,
    starts_at: (ev.starts_at || '').replace(' ', 'T').slice(0, 16), ends_at: (ev.ends_at || '').replace(' ', 'T').slice(0, 16),
  }))
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value })
  const save = async () => {
    setErr('')
    try {
      const start = Number(f.all_day) ? f.starts_at.slice(0, 10) : f.starts_at
      let end = f.ends_at
      if (!Number(f.all_day) && !end && start) { const t = new Date(start); t.setMinutes(t.getMinutes() + 60); end = `${isoDate(t)}T${t.toTimeString().slice(0, 5)}` }
      await api.post('event_save', { ...f, starts_at: start, ends_at: Number(f.all_day) ? '' : end })
      await d.reload(); toast('Saved to calendar'); onClose()
    } catch (e) { setErr(e.message) }
  }
  const del = async () => {
    const { id, ...copy } = ev
    await api.post('event_delete', { id }); await d.reload(); onClose()
    toast('Event deleted', { action: { label: 'Undo', onClick: async () => { await api.post('event_save', copy); d.reload() } } })
  }
  return (
    <Modal title={ev.id ? 'Edit event' : 'New event'} onClose={onClose}
      footer={<>{ev.id && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={del}><Icon name="trash" />Delete</button>}
        <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <label className="field full">What<input autoFocus value={f.title} onChange={set('title')} placeholder="e.g. Interview with Thabo, Staff meeting" /></label>
        <label className="field">Type<select value={f.kind} onChange={set('kind')}>{EVENT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
        <label className="check-line" style={{ alignSelf: 'end' }}><input type="checkbox" checked={!!Number(f.all_day)} onChange={set('all_day')} />All day</label>
        <label className="field">Starts<input type={Number(f.all_day) ? 'date' : 'datetime-local'} value={Number(f.all_day) ? f.starts_at.slice(0, 10) : f.starts_at} onChange={set('starts_at')} /></label>
        {!Number(f.all_day) && <label className="field">Ends <span className="hint">Leave blank for one hour</span><input type="datetime-local" value={f.ends_at} onChange={set('ends_at')} /></label>}
        <label className="field">Where<input value={f.location} onChange={set('location')} placeholder="Greenstone store, Teams call…" /></label>
        <label className="field">Store
          <select value={f.store_id || ''} onChange={(e) => setF({ ...f, store_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">—</option>{d.activeStores.map((s) => <option key={s.id} value={s.id}>{s.name.replace('Cash Converters ', '')}</option>)}
          </select>
        </label>
        <label className="field full">Notes<textarea value={f.notes || ''} onChange={set('notes')} /></label>
      </div>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------- notebook
export function NotebookWidget() {
  const d = useData()
  const [open, setOpen] = useState(null)
  const [quick, setQuick] = useState('')
  const notes = d.notebook || []
  const add = async () => {
    if (!quick.trim()) return
    const [title, ...rest] = quick.trim().split('\n')
    await api.post('notebook_save', { title: title.slice(0, 160), body: rest.join('\n') }); setQuick(''); d.reload()
  }
  return (
    <div className="notebook">
      <div className="row" style={{ gap: 6 }}>
        <input value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Jot something down and press Enter…" />
        <button className="btn sm" onClick={add} aria-label="Add note"><Icon name="plus" /></button>
      </div>
      <div className="note-list">
        {notes.length === 0 && <p className="small muted">No notes yet.</p>}
        {notes.map((n) => (
          <button key={n.id} className={`note-chip ${n.color || ''}`} onClick={() => setOpen(n)}>
            {Number(n.pinned) ? <span className="badge" style={{ marginRight: 6 }}>Pinned</span> : null}<b>{n.title || 'Untitled'}</b>
            {n.body && <span className="small muted note-preview">{n.body}</span>}
          </button>
        ))}
      </div>
      {open && <NoteEditor note={open} onClose={() => { setOpen(null); d.reload() }} />}
    </div>
  )
}

function NoteEditor({ note, onClose }) {
  const d = useData()
  const toast = useToast()
  const [n, setN] = useState(note)
  const [saved, setSaved] = useState(true)
  const timer = useRef()
  const change = (patch) => {
    const next = { ...n, ...patch }; setN(next); setSaved(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => { await api.post('notebook_save', next); setSaved(true) }, 700) // autosave
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const close = async () => { clearTimeout(timer.current); if (!saved) await api.post('notebook_save', n); onClose() }
  const del = async () => {
    clearTimeout(timer.current)
    const { id, ...copy } = n
    await api.post('notebook_delete', { id }); onClose()
    toast('Note deleted', { action: { label: 'Undo', onClick: async () => { await api.post('notebook_save', copy); d.reload() } } })
  }
  return (
    <Modal title="Note" onClose={close}
      footer={<><button className="btn danger" style={{ marginRight: 'auto' }} onClick={del}><Icon name="trash" />Delete</button>
        <span className="small muted">{saved ? 'Saved' : 'Saving…'}</span><button className="btn primary" onClick={close}>Done</button></>}>
      <input className="note-title" value={n.title} onChange={(e) => change({ title: e.target.value })} placeholder="Title" />
      <textarea className="note-body" value={n.body || ''} onChange={(e) => change({ body: e.target.value })} placeholder="Write here…" />
      <div className="row">
        <label className="check-line"><input type="checkbox" checked={!!Number(n.pinned)} onChange={(e) => change({ pinned: e.target.checked ? 1 : 0 })} />Pin to top</label>
        <span className="row" style={{ gap: 6, marginLeft: 'auto' }}>
          {['', 'yellow', 'pink', 'blue', 'green'].map((c) => (
            <button key={c || 'none'} className={`swatch-sm note-${c || 'plain'} ${n.color === c ? 'on' : ''}`} aria-label={`Colour ${c || 'plain'}`} onClick={() => change({ color: c })} />
          ))}
        </span>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- notifications bell
export function Bell() {
  const d = useData()
  const [open, setOpen] = useState(false)
  const list = d.notifications || []
  const unread = list.filter((n) => !n.read_at).length
  const click = async (n) => {
    setOpen(false)
    if (!n.read_at) { await api.post('notifications_read', { id: n.id }); d.reload() }
    if (n.link) window.location.hash = n.link
  }
  return (
    <div className="bell-wrap">
      <button className="btn ghost sm icon bell" aria-label={`Notifications${unread ? `, ${unread} new` : ''}`} onClick={() => setOpen(!open)}>
        <Icon name="bell" width="20" height="20" />{unread > 0 && <span className="bell-count">{unread}</span>}
      </button>
      {open && (
        <>
          <div className="bell-back" onClick={() => setOpen(false)} />
          <div className="bell-panel card" role="dialog" aria-label="Notifications">
            <div className="spread" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
              <b>Notifications</b>
              {unread > 0 && <button className="btn ghost sm" onClick={async () => { await api.post('notifications_read', { all: 1 }); d.reload() }}>Mark all read</button>}
            </div>
            {list.length === 0 && <p className="small muted" style={{ padding: 14, margin: 0 }}>Nothing yet. Pay-day reminders and monthly reports will show here.</p>}
            {list.map((n) => (
              <button key={n.id} className={`notif ${n.read_at ? '' : 'unread'}`} onClick={() => click(n)}>
                <b>{n.title}</b><span className="small muted">{(n.body || '').split('\n')[0]}</span>
                <span className="small muted">{fmtDate(n.created_at)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
