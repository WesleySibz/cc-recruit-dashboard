import { useMemo, useState } from 'react'
import { api, isDemo } from '../api.js'
import { useData } from '../App.jsx'
import { calendarItems, isoDate, fmtDate } from '../lib.js'
import { Icon, Sheet, useToast, go } from '../components/ui.jsx'
import { EventForm, monthGrid, nextHour } from '../components/Desk.jsx'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const LEGEND = [['meeting', 'Meetings'], ['interview', 'Interviews'], ['pay', 'Pay day'], ['report', 'Monthly report'], ['review', 'Staff reviews'], ['holiday', 'Public holidays'], ['closing', 'Vacancy closes']]

export default function CalendarPage() {
  const d = useData()
  const toast = useToast()
  const now = new Date()
  const [view, setView] = useState(new Date(now.getFullYear(), now.getMonth(), 1))
  const [day, setDay] = useState(isoDate(now))
  const [editing, setEditing] = useState(null)
  const [feed, setFeed] = useState('')
  const [detail, setDetail] = useState(null)
  const days = monthGrid(view.getFullYear(), view.getMonth())
  const items = useMemo(() => calendarItems(d, days[0], days[41]), [d, view])
  const byDay = useMemo(() => { const m = {}; for (const it of items) (m[it.date] ||= []).push(it); return m }, [items])
  const today = isoDate(now)
  const dayItems = byDay[day] || calendarItems(d, new Date(day), new Date(day))

  const makeFeed = async () => {
    if (isDemo()) { setFeed('https://your-domain.co.za/recruit/api/ics.php?t=demo-link-appears-here'); return }
    const { token } = await api.post('ics_link')
    setFeed(new URL(`api/ics.php?t=${token}`, window.location.href).href)
  }

  return (
    <>
      <div className="page-head">
        <div><h1>Calendar</h1><p>Your meetings plus pay days, report days, staff reviews, closing dates and public holidays</p></div>
        <button className="btn primary" onClick={() => setEditing({ starts_at: day === today ? nextHour() : `${day}T09:00` })}><Icon name="plus" />New meeting</button>
      </div>
      <div className="detail-grid">
        <div className="card card-pad">
          <div className="spread" style={{ marginBottom: 12 }}>
            <button className="btn sm" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}>‹ Previous</button>
            <h2>{view.toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}</h2>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" onClick={() => { setView(new Date(now.getFullYear(), now.getMonth(), 1)); setDay(today) }}>Today</button>
              <button className="btn sm" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}>Next ›</button>
            </div>
          </div>
          <div className="cal-grid big">
            {DOW.map((x) => <span key={x} className="dow">{x}</span>)}
            {days.map((dt) => {
              const key = isoDate(dt), its = byDay[key] || []
              return (
                <div key={key} role="button" tabIndex={0} onClick={() => setDay(key)} onDoubleClick={() => setEditing({ starts_at: `${key}T09:00` })}
                  onKeyDown={(e) => e.key === 'Enter' && setDay(key)}
                  className={`cal-cell ${dt.getMonth() !== view.getMonth() ? 'other' : ''} ${key === today ? 'today' : ''} ${key === day ? 'selected' : ''} ${its.some((x) => x.kind === 'holiday') ? 'holiday' : ''}`}>
                  <span className="cal-num">{dt.getDate()}</span>
                  {its.slice(0, 3).map((x, i) => <button type="button" key={i} className={`chip ${x.kind}`} title={x.title} onClick={(e) => { e.stopPropagation(); setDay(key); setDetail(x) }}>{x.time ? `${x.time} ` : ''}{x.title}</button>)}
                  {its.length > 3 && <span className="small muted">+{its.length - 3} more</span>}
                </div>
              )
            })}
          </div>
          <div className="row legend" style={{ marginTop: 12 }}>{LEGEND.map(([k, l]) => <span key={k} className="small"><i className={`dot ${k}`} /> {l}</span>)}</div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head"><h2>{day === today ? 'Today' : fmtDate(day)}</h2>
              <button className="btn sm" onClick={() => setEditing({ starts_at: `${day}T09:00` })}><Icon name="plus" />Add</button></div>
            <div className="card-body stack" style={{ gap: 6 }}>
              {dayItems.length === 0 && <p className="small muted" style={{ margin: 0 }}>Nothing planned. Double-click a day to add a meeting.</p>}
              {dayItems.map((x, i) => (
                <button key={i} className="agenda-item" onClick={() => (x.event ? setEditing(x.event) : x.link && go(x.link))}>
                  <span className={`kind-bar ${x.kind}`} />
                  <span className="grow"><b>{x.title}</b><span className="small muted">{x.time ? `${x.time}${x.end ? `–${x.end}` : ''}` : 'All day'}{x.event?.location ? ` · ${x.event.location}` : ''}</span></span>
                </button>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h2>See it on your phone</h2></div>
            <div className="card-body stack" style={{ gap: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>Add this calendar once to the calendar app on your phone (Google Calendar, Samsung or iPhone). Meetings, pay days and holidays then show there too, and update by themselves.</p>
              {!feed ? <button className="btn" onClick={makeFeed}>Get my calendar link</button> : (
                <>
                  <input readOnly value={feed} onFocus={(e) => e.target.select()} className="mono small" />
                  <div className="row">
                    <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(feed); toast('Link copied') }}><Icon name="copy" />Copy link</button>
                    <a className="btn sm" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feed.replace(/^https:/, 'webcal:'))}`} target="_blank" rel="noopener">Add to Google Calendar</a>
                    <a className="btn sm" href={feed.replace(/^https:/, 'webcal:')}>Add to iPhone / Outlook</a>
                  </div>
                  <p className="small muted" style={{ margin: 0 }}>Keep this link private, because anyone who has it can see the calendar. Getting a new link stops the old one.</p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      {editing && <EventForm ev={editing} onClose={() => setEditing(null)} />}
      {detail && (
        <Sheet title={detail.title} onClose={() => setDetail(null)}
          actions={detail.event ? <button className="btn primary" onClick={() => { setEditing(detail.event); setDetail(null) }}>Edit</button>
            : detail.link ? <button className="btn primary" onClick={() => { go(detail.link); setDetail(null) }}>Open</button> : null}>
          <p style={{ margin: 0 }}><b>{fmtDate(detail.date)}</b>{detail.time ? ` · ${detail.time}${detail.end ? `–${detail.end}` : ''}` : ' · all day'}</p>
          {detail.event?.location && <p style={{ margin: 0 }}><b>Where:</b> {detail.event.location}</p>}
          {detail.event?.notes && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{detail.event.notes}</p>}
        </Sheet>
      )}
    </>
  )
}
