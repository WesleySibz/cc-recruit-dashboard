import '@fontsource-variable/geist'
// Public Apply page: lists open jobs and sends applications (with CV) straight into the dashboard.
// Link from any ad: apply.html?job=12&src=indeed — "src" records which board or channel it came from.
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './apply.css'

const API = 'api/index.php'
const params = new URLSearchParams(location.search)
const TRANSPORT = [['minibus_taxi', 'Minibus taxi'], ['bus', 'Bus'], ['train', 'Train'], ['own_car', 'Own car'], ['lift_club', 'Lift club / a lift'], ['walk', 'Walk'], ['bicycle', 'Bicycle'], ['ehailing', 'Uber / Bolt'], ['motorbike', 'Motorbike']]
const DEMO = {
  demo: true, open: true, retention_months: 12, form_token: 'demo',
  stores: [{ id: 1, name: 'Cash Converters Greenstone' }, { id: 2, name: 'Cash Converters Southgate' }, { id: 3, name: 'Cash Converters Elgin' }],
  jobs: [
    { id: 1, title: 'Sales Assistant', store: 'Cash Converters Greenstone', store_id: 1, employment_type: 'Full-time', shift_start: '08:30', shift_end: '18:30', weekends: 1, description: 'Front-of-store sales, customer service, merchandising.' },
    { id: 3, title: 'Cashier', store: 'Cash Converters Southgate', store_id: 2, employment_type: 'Full-time', shift_start: '07:00', shift_end: '19:00', weekends: 1, description: 'Till operation, cash-ups, loans counter support.' },
  ],
}
const short = (s) => String(s || '').replace(/^Cash Converters\s+/i, '')

function Apply() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [job, setJob] = useState(params.get('job') || '')
  const [sent, setSent] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    fetch(`${API}?r=public_jobs`).then((r) => { if (!r.ok) throw new Error(); return r.json() }).then(setData).catch(() => {
      // Local preview without the PHP server: show sample jobs so the page can be tried out.
      if (!import.meta.env.VITE_DESKTOP && /^(localhost|127\.)/.test(location.hostname)) setData(DEMO)
      else setErr('Could not load the jobs. Please try again later.')
    })
  }, [])

  if (err) return <Shell><p className="error">{err}</p></Shell>
  if (!data) return <Shell><p>Loading jobs…</p></Shell>
  if (!data.open) return <Shell><h1>Applications are closed</h1><p>We’re not taking online applications right now. Please visit the store.</p></Shell>
  if (sent) return (
    <Shell>
      <div className="done">✓</div>
      <h1>Thank you, we received your application</h1>
      <p>{sent.job ? `For ${sent.job} at ${short(sent.store)}.` : `For ${short(sent.store)}.`} If you are shortlisted, we’ll contact you by phone or email.</p>
    </Shell>
  )

  const chosen = data.jobs.find((j) => String(j.id) === String(job))
  const submit = async (e) => {
    e.preventDefault()
    setErr(''); setBusy(true)
    const fd = new FormData(e.currentTarget)
    fd.set('src', params.get('src') || '')
    fd.set('form_token', data.form_token)
    if (data.demo) { setSent({ job: chosen?.title, store: chosen?.store || 'Cash Converters Greenstone' }); setBusy(false); return }
    try {
      const r = await fetch(`${API}?r=public_apply`, { method: 'POST', headers: { 'X-CC-Request': '1' }, body: fd })
      const out = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(out.error || 'Something went wrong. Please try again.')
      setSent(out); window.scrollTo(0, 0)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  return (
    <Shell>
      <h1>Work with us</h1>
      <p className="muted">Choose a job, fill in your details and attach your CV. It takes about 3 minutes.</p>
      {!job && (
        <div className="jobs">
          {data.jobs.length === 0 && <p>There are no open jobs at the moment. You can still send your CV below for future openings.</p>}
          {data.jobs.map((j) => (
            <button type="button" key={j.id} className="job" onClick={() => setJob(String(j.id))}>
              <b>{j.title}</b>
              <span>{short(j.store)} · {j.employment_type}{j.shift_start ? ` · ${j.shift_start}–${j.shift_end}` : ''}{Number(j.weekends) ? ' incl. weekends' : ''}</span>
              {j.description && <span className="desc">{j.description}</span>}
              <span className="go">Apply →</span>
            </button>
          ))}
          <button type="button" className="job general" onClick={() => setJob('general')}><b>Send my CV for future jobs</b><span>We’ll keep it on file for any store</span></button>
        </div>
      )}
      {job && (
        <form onSubmit={submit} className="form">
          <div className="chosen">
            <div><b>{chosen ? chosen.title : 'Future jobs'}</b><span>{chosen ? `${short(chosen.store)} · ${chosen.employment_type}` : 'Any of our stores'}</span></div>
            <button type="button" className="link" onClick={() => setJob('')}>Change</button>
          </div>
          {chosen ? <input type="hidden" name="vacancy_id" value={chosen.id} /> : (
            <label>Which store is closest to you?
              <select name="store_id" required defaultValue="">{[<option key="" value="" disabled>Choose a store</option>, ...data.stores.map((s) => <option key={s.id} value={s.id}>{short(s.name)}</option>)]}</select>
            </label>
          )}
          <div className="two">
            <label>First name<input name="first_name" required autoComplete="given-name" /></label>
            <label>Surname<input name="last_name" required autoComplete="family-name" /></label>
          </div>
          <div className="two">
            <label>Cellphone<input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="072 123 4567" /></label>
            <label>Email<input name="email" type="email" autoComplete="email" /></label>
          </div>
          <label>Your CV <span className="hint">PDF, Word, or a clear photo of each page</span>
            <input name="cv" type="file" required accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,image/*" />
          </label>
          <div className="two">
            <label>Where do you live? <span className="hint">Suburb or township</span><input name="home_area" /></label>
            <label>How would you get to work?
              <select name="transport" defaultValue=""><option value="">Choose…</option>{TRANSPORT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
          </div>
          <div className="two">
            <label>Travel time, one way (minutes)<input name="commute_minutes" type="number" min="0" inputMode="numeric" /></label>
            <label>Can you work early or late shifts?
              <select name="late_shift_ok" defaultValue=""><option value="">Choose…</option><option value="yes">Yes</option><option value="needs_transport">Only if transport is arranged</option><option value="no">No</option></select>
            </label>
          </div>
          <label>Anything you’d like us to know? <span className="hint">Optional</span><textarea name="message" rows={3} /></label>
          {/* Hidden from people; bots fill it in and are rejected. */}
          <input name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
          <label className="consent">
            <input type="checkbox" name="consent" value="1" required />
            <span>I agree that {chosen ? short(chosen.store) : 'the store'} may use my information to consider me for work, and may check my ID,
              qualifications and references. If I’m not successful, my information will be deleted after {data.retention_months} months.
              I can ask to see or delete it at any time. (POPIA)</span>
          </label>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="send" disabled={busy}>{busy ? 'Sending…' : 'Send my application'}</button>
        </form>
      )}
    </Shell>
  )
}

const Shell = ({ children }) => (
  <>
    <header className="top"><div className="strip">Cash Converters · Careers</div><div className="band"><span className="mark">CC</span><b>Join our team</b></div></header>
    <main className="wrap">{children}</main>
  </>
)

createRoot(document.getElementById('apply')).render(<StrictMode><Apply /></StrictMode>)
