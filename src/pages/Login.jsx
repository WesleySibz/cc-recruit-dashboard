import { useState, useEffect } from 'react'
import { api, isDemo } from '../api.js'
import { PinPad, pinToken } from '../components/Pin.jsx'

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState(false)
  const [usePin, setUsePin] = useState(() => !!pinToken())
  const [forgot, setForgot] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => { setDemo(isDemo()) }, [])

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try { onLogin((await api.post('login', { email, password })).user) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return (
    <div className="login-wrap">
      <div className="card card-pad login">
        <div className="brand">
          <div className="brand-mark">CC</div>
          <div><div className="brand-name">Recruitment Desk</div><div className="brand-sub">Private store recruitment</div></div>
        </div>
        {forgot ? <ForgotPassword startEmail={email} onDone={(msg) => { setForgot(false); setPassword(''); setNotice(msg) }} onCancel={() => setForgot(false)} />
          : usePin ? <PinPad onLogin={onLogin} onUsePassword={() => setUsePin(false)} /> : (
        <form onSubmit={submit}>
          <label className="field">Email
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required={!demo} />
          </label>
          <label className="field">Password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required={!demo} />
          </label>
          {notice && <div className="alert good" role="status" style={{ margin: 0 }}><span className="grow">{notice}</span></div>}
          {error && <div className="error" role="alert">{error}</div>}
          <button className="btn primary" disabled={busy} style={{ justifyContent: 'center' }}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <button type="button" className="btn ghost sm" style={{ justifySelf: 'center' }} onClick={() => { setError(''); setNotice(''); setForgot(true) }}>Forgot password?</button>
          {demo && <p className="small muted" style={{ margin: 0 }}>Demo mode: any email and password will open the sample dashboard.</p>}
          <p className="small muted" style={{ margin: 0 }}>Private system. Candidate information is processed under POPIA and access is logged.</p>
        </form>
        )}
      </div>
    </div>
  )
}

/** Forgot password: email → 8-digit code from email (15 minutes) → new password. */
function ForgotPassword({ startEmail, onDone, onCancel }) {
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState(startEmail || '')
  const [code, setCode] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn() } catch (e) { setErr(e.message) } finally { setBusy(false) } }

  const sendCode = (e) => {
    e.preventDefault()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr('Enter the email you sign in with')
    run(async () => { await api.post('reset_request', { email: email.trim() }); setStep('code') })
  }
  const save = (e) => {
    e.preventDefault()
    if (code.replace(/\D/g, '').length !== 8) return setErr('The code has 8 digits')
    if (pw.length < 10) return setErr('Use at least 10 characters for the new password')
    if (pw !== pw2) return setErr('The two passwords are not the same')
    run(async () => {
      await api.post('reset_confirm', { email: email.trim(), code, password: pw })
      onDone('Password changed. Sign in with your new password.')
    })
  }
  return step === 'email' ? (
    <form onSubmit={sendCode}>
      <h2 style={{ margin: 0 }}>Forgot password</h2>
      <p className="small muted" style={{ margin: 0 }}>We’ll email you an 8-digit code. It works for 15 minutes.</p>
      <label className="field">Email you sign in with
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      </label>
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn primary" disabled={busy} style={{ justifyContent: 'center' }}>{busy ? 'Sending…' : 'Email me a code'}</button>
      <button type="button" className="btn ghost sm" style={{ justifySelf: 'center' }} onClick={onCancel}>Back to sign in</button>
    </form>
  ) : (
    <form onSubmit={save}>
      <h2 style={{ margin: 0 }}>Check your email</h2>
      <p className="small muted" style={{ margin: 0 }}>If <b>{email}</b> has a login, a code is on its way. Look in Spam if it’s not there in a minute.</p>
      <label className="field">8-digit code
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={9} value={code} onChange={(e) => setCode(e.target.value)}
          style={{ letterSpacing: '.3em', fontSize: '1.3rem', textAlign: 'center' }} autoFocus />
      </label>
      <label className="field">New password (10+ characters)
        <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </label>
      <label className="field">New password again
        <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </label>
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn primary" disabled={busy} style={{ justifyContent: 'center' }}>{busy ? 'Saving…' : 'Save new password'}</button>
      <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => run(async () => { await api.post('reset_request', { email: email.trim() }); setCode(''); setErr('') })}>Send a new code</button>
        <button type="button" className="btn ghost sm" onClick={onCancel}>Back to sign in</button>
      </div>
      {isDemo() && <p className="small muted" style={{ margin: 0 }}>Demo mode: the code is 12345678.</p>}
    </form>
  )
}
