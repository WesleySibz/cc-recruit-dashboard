import { useState } from 'react'
import { api, isDemo } from '../api.js'
import { useData } from '../App.jsx'
import { BANKS, fmtDateTime } from '../lib.js'
import { payDate } from '../bible.js'
import { Icon, Modal, useToast, go } from './ui.jsx'

// ---------------------------------------------------------------- Gmail in 3 steps
export function GmailWizard({ onClose }) {
  const d = useData()
  const toast = useToast()
  const [step, setStep] = useState(1)
  const [email, setEmail] = useState(d.inbox?.mailbox || '')
  const [app, setApp] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState(null)
  const clean = app.replace(/\s/g, '')

  const connect = async () => {
    setErr(''); setBusy(true)
    try {
      await api.post('inbox_settings_save', {
        inbox_enabled: 1, inbox_host: 'imap.gmail.com', inbox_port: 993, inbox_secure: 'ssl', inbox_user: email.trim(), inbox_pass: clean,
        inbox_folder: 'INBOX', inbox_match: 'keywords', inbox_after: 'bin', inbox_label: 'Recruitment Desk CVs', inbox_days: 30,
        smtp_host: 'smtp.gmail.com', smtp_port: 465, confirm_password: pw,
      })
      const t = await api.get('inbox_test')
      if (!t.ok) { setErr(t.error); setBusy(false); return }
      const { result: r } = await api.post('inbox_run')
      setResult(r); setStep(4); await d.reload()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  return (
    <Modal title="Connect Gmail" onClose={onClose}
      footer={step === 4 ? <button className="btn primary" onClick={onClose}>Done</button> : (
        <>
          {step > 1 && <button className="btn" onClick={() => setStep(step - 1)}>Back</button>}
          {step === 1 && <button className="btn primary big" disabled={!/^[^\s@]+@gmail\.com$|^[^\s@]+@googlemail\.com$|^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())} onClick={() => setStep(2)}>Next</button>}
          {step === 2 && <button className="btn primary big" onClick={() => setStep(3)}>I have the 16 letters</button>}
          {step === 3 && <button className="btn primary big" disabled={busy || clean.length !== 16 || (!pw && !isDemo())} onClick={connect}>{busy ? 'Connecting…' : 'Connect'}</button>}
        </>
      )}>
      <div className="steps"><span className={step >= 1 ? 'on' : ''}>1</span><i /><span className={step >= 2 ? 'on' : ''}>2</span><i /><span className={step >= 3 ? 'on' : ''}>3</span></div>
      {step === 1 && (
        <div className="stack" style={{ gap: 12 }}>
          <h3>Which Gmail do the CVs arrive in?</h3>
          <input type="email" className="big-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="yourname@gmail.com" autoFocus />
          <p className="small muted" style={{ margin: 0 }}>CVs with a PDF or Word file will be turned into candidates automatically. Other email is left alone.</p>
        </div>
      )}
      {step === 2 && (
        <div className="stack" style={{ gap: 12 }}>
          <h3>Ask Google for a special password</h3>
          <p style={{ margin: 0 }}>Google gives a separate 16-letter password just for this dashboard. Your normal Gmail password stays private.</p>
          <a className="btn primary big" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener"><Icon name="mail" />Open Google (new tab)</a>
          <ol className="big-steps">
            <li>Sign in to Google if it asks.</li>
            <li>Under <b>App name</b>, type <b>Recruitment Desk</b> and press <b>Create</b>.</li>
            <li>Google shows 16 letters in a yellow box. Copy them, then come back to this tab.</li>
          </ol>
          <p className="small muted" style={{ margin: 0 }}>If Google says the page isn’t available, first turn on <b>2-Step Verification</b> (Google Account → Security), then try again.</p>
        </div>
      )}
      {step === 3 && (
        <div className="stack" style={{ gap: 12 }}>
          <h3>Paste the 16 letters</h3>
          <input className="big-input mono" value={app} onChange={(e) => setApp(e.target.value)} placeholder="abcd efgh ijkl mnop" autoFocus autoComplete="off" />
          <span className="small" style={{ color: clean.length === 16 ? 'var(--good)' : 'var(--fg-2)' }}>{clean.length}/16 letters{clean.length === 16 ? ' ✓' : ''}</span>
          <label className="field">Your Recruitment Desk password (to confirm it’s you)
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
          {err && <div className="alert critical"><Icon name="alert" /><span className="grow">{err}</span></div>}
        </div>
      )}
      {step === 4 && (
        <div className="stack" style={{ gap: 12, textAlign: 'center' }}>
          <div className="big-tick">✓</div>
          <h3>Gmail is connected</h3>
          <p style={{ margin: 0 }}>{result ? `${result.imported} new CV${result.imported === 1 ? '' : 's'} found just now.` : ''} From now on new CVs come in by themselves every 15 minutes.</p>
          <p className="small muted" style={{ margin: 0 }}>Imported emails move to Gmail’s Bin, where they stay for 30 days. To disconnect, delete “Recruitment Desk” on the same Google page.</p>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------- getting started
export function GettingStarted({ onGmail }) {
  const d = useData()
  const [hidden, setHidden] = useState(!!d.prefs.setupDone)
  if (!d.can('settings.business') || hidden) return null
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
  const steps = [
    { done: !!d.inbox?.enabled, title: 'Connect Gmail', text: 'CVs that arrive by email become candidates automatically.', action: <button className="btn sm primary" onClick={onGmail}>Connect</button> },
    { done: (d.employees || []).length > 0, title: 'Bring in your staff', text: 'Import your Excel staff list, or a link to it.', action: <button className="btn sm" onClick={() => go('employees?import')}>Import</button> },
    { done: (d.employees || []).some((e) => e.pay_rate), title: 'Set up pay day', text: 'Choose your pay day and add each person’s pay and bank.', action: <button className="btn sm" onClick={() => go('settings#payday')}>Set up</button> },
    { done: standalone, title: 'Install the app', text: 'On the laptop: the install icon in the address bar. On the phone: Share or menu → Add to Home screen.', action: null },
    { done: !!d.prefs.pushOn || (typeof Notification !== 'undefined' && Notification.permission === 'granted'), title: 'Turn on phone notifications', text: 'Pay-day reminders and new applications on your lock screen.', action: <button className="btn sm" onClick={() => go('settings#notifications')}>Turn on</button> },
    { done: !!d.prefs.backupChosen, title: 'Choose a backup folder', text: 'Pick your OneDrive or Google Drive folder so old CVs move to free cloud storage.', action: <button className="btn sm" onClick={() => go('settings#storage')}>Choose</button> },
  ]
  const left = steps.filter((s) => !s.done).length
  if (left === 0) return null
  return (
    <div className="card getting-started" style={{ marginBottom: 16 }}>
      <div className="card-head"><div><h2>Getting started</h2><p className="small muted" style={{ margin: '2px 0 0' }}>{steps.length - left} of {steps.length} done. Each step takes a few minutes.</p></div>
        <button className="btn ghost sm" onClick={() => { setHidden(true); d.savePrefs({ setupDone: true }) }}>Hide</button></div>
      <div className="card-body gs-list">
        {steps.map((s, i) => (
          <div key={i} className={`gs-item ${s.done ? 'done' : ''}`}>
            <span className="gs-num">{s.done ? '✓' : i + 1}</span>
            <span className="grow"><b>{s.title}</b><span className="small muted">{s.text}</span></span>
            {!s.done && s.action}
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- pay day, reminders, verse
export function ScheduleSettings() {
  const d = useData()
  const toast = useToast()
  const s = d.schedule || {}
  const [f, setF] = useState({
    pay_day_rule: s.pay_day_rule || 'day:25', pay_reminder_days: s.pay_reminder_days || 3, report_notice_days: s.report_notice_days || 3,
    notify_email: s.notify_email !== '0', business_bank: d.prefs.businessBank || '',
  })
  const [bday, setBday] = useState(d.prefs.birthday || '')
  const day = /^day:(\d+)$/.exec(f.pay_day_rule)?.[1] || 'last'
  const now = new Date()
  const preview = [0, 1, 2].map((n) => payDate(now.getFullYear(), now.getMonth() + n, f.pay_day_rule))
  const save = async () => {
    await api.post('schedule_save', { ...f, notify_email: f.notify_email ? 1 : 0 })
    await d.savePrefs({ businessBank: f.business_bank, birthday: bday })
    await d.reload(); toast('Saved')
  }
  const testNow = async () => { const r = await api.post('tasks_run'); await d.reload(); toast(r.done.length ? `Sent: ${r.done.join(', ')}` : 'Nothing due today') }
  return (
    <div className="card" id="payday">
      <div className="card-head"><div><h2>Pay day &amp; reminders</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Reminders show under the bell and, if switched on, arrive in your Gmail</p></div></div>
      <div className="card-body form-grid">
        <label className="field">Staff are paid on
          <select value={day} onChange={(e) => setF({ ...f, pay_day_rule: e.target.value === 'last' ? 'last' : `day:${e.target.value}` })}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>the {n}{[1, 21, 31].includes(n) ? 'st' : [2, 22].includes(n) ? 'nd' : [3, 23].includes(n) ? 'rd' : 'th'} of the month</option>)}
            <option value="last">the last day of the month</option>
          </select>
          <span className="hint">If that day is a weekend or public holiday, pay day moves to the working day before. Next: {preview.map((p) => p.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })).join(', ')}</span>
        </label>
        <label className="field">Your business bank <span className="hint">For a quick “Open my banking” button on Pay day</span>
          <select value={f.business_bank} onChange={(e) => setF({ ...f, business_bank: e.target.value })}><option value="">—</option>{BANKS.filter((b) => b.url).map((b) => <option key={b.name}>{b.name}</option>)}</select>
        </label>
        <label className="field">Remind me before pay day
          <select value={f.pay_reminder_days} onChange={(e) => setF({ ...f, pay_reminder_days: e.target.value })}>{[1, 2, 3, 5, 7].map((n) => <option key={n} value={n}>{n} day{n > 1 ? 's' : ''} before</option>)}</select>
        </label>
        <label className="field">Tell me the monthly report is coming
          <select value={f.report_notice_days} onChange={(e) => setF({ ...f, report_notice_days: e.target.value })}>{[1, 2, 3, 5, 7].map((n) => <option key={n} value={n}>{n} day{n > 1 ? 's' : ''} before month end</option>)}</select>
        </label>
        <label className="check-line full"><input type="checkbox" checked={f.notify_email} onChange={(e) => setF({ ...f, notify_email: e.target.checked })} />
          <span>Also email reminders and the monthly report (as an Excel file) to my Gmail <span className="muted">{d.inbox?.mailbox ? `(${d.inbox.mailbox})` : '(connect Gmail first)'}</span></span></label>
        <label className="field">Your birthday <span className="hint">For a birthday verse on the day</span>
          <input type="date" value={bday ? `2000-${bday}` : ''} onChange={(e) => setBday(e.target.value ? e.target.value.slice(5) : '')} /></label>
        <label className="field">Verse in the bottom-right corner
          <select value={d.prefs.verseCorner || 'open'} onChange={(e) => d.savePrefs({ verseCorner: e.target.value })}>
            <option value="open">Show it</option><option value="min">Show a small button</option><option value="off">Hide it</option>
          </select>
        </label>
        <div className="row full">
          <button className="btn primary" onClick={save}>Save</button>
          <button className="btn" onClick={testNow}>Check reminders now</button>
          {s.tasks_last_run && <span className="small muted">Last automatic check {fmtDateTime(s.tasks_last_run)}</span>}
        </div>
      </div>
    </div>
  )
}
