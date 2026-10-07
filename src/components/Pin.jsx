import { useEffect, useState } from 'react'
import { api, isDemo } from '../api.js'
import { fmtDateTime } from '../lib.js'
import { Icon, Modal, useToast } from './ui.jsx'

// Quick PIN unlock. The phone keeps a long random device key; the server keeps only its
// fingerprint plus a hashed PIN. Five wrong PINs switch it off for that device.
const KEY = 'cc-pin-device'
export const pinToken = () => { try { return localStorage.getItem(KEY) || '' } catch { return '' } }
const setToken = (t) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY) } catch { /* ignore */ } }

/** Big-number PIN pad shown on the sign-in screen when this device has a PIN. */
export function PinPad({ onLogin, onUsePassword }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const press = async (k) => {
    if (busy) return
    if (k === 'del') return setPin(pin.slice(0, -1))
    const next = (pin + k).slice(0, 4)
    setPin(next); setErr('')
    if (next.length === 4) {
      setBusy(true)
      try { onLogin((await api.post('pin_login', { token: pinToken(), pin: next })).user) }
      catch (e) {
        setErr(e.message); setPin('')
        if (e.status === 403 || e.status === 404) { setToken(''); setTimeout(onUsePassword, 1800) }
      } finally { setBusy(false) }
    }
  }
  useEffect(() => {
    const k = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del') }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })
  return (
    <div className="stack" style={{ gap: 12 }}>
      <p style={{ margin: 0, textAlign: 'center' }}>Enter your 4-digit PIN</p>
      <div className="pin-dots" aria-label={`${pin.length} of 4 digits entered`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      {err && <div className="error" role="alert" style={{ textAlign: 'center' }}>{err}</div>}
      <div className="pin-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => <button key={n} type="button" onClick={() => press(n)}>{n}</button>)}
        <span />
        <button type="button" onClick={() => press('0')}>0</button>
        <button type="button" onClick={() => press('del')} aria-label="Delete">⌫</button>
      </div>
      <button type="button" className="btn ghost" onClick={onUsePassword}>Use my password instead</button>
    </div>
  )
}

/** Settings card: turn the PIN on/off for this device and see other devices. */
export function PinSettings() {
  const toast = useToast()
  const [has, setHas] = useState(!!pinToken())
  const [devices, setDevices] = useState([])
  const [setting, setSetting] = useState(false)
  const load = () => api.get('pin_devices').then((r) => setDevices(r.devices)).catch(() => {})
  useEffect(() => { load() }, [])
  const removeThis = async () => { await api.post('pin_remove', { token: pinToken() }).catch(() => {}); setToken(''); setHas(false); load(); toast('PIN switched off on this device') }
  return (
    <div className="card">
      <div className="card-head"><div><h2>Quick PIN unlock</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Open the app with a 4-digit PIN instead of your full password, on your own phone or laptop</p></div></div>
      <div className="card-body stack" style={{ gap: 10 }}>
        {has
          ? <div className="row"><span className="badge good"><Icon name="check" />PIN is on for this device</span><button className="btn sm" onClick={removeThis}>Switch off here</button></div>
          : <button className="btn primary" style={{ justifySelf: 'start' }} onClick={() => setSetting(true)}>Set up a PIN on this device</button>}
        {devices.length > 0 && (
          <div>
            <div className="small muted" style={{ marginBottom: 4 }}>Devices with a PIN</div>
            {devices.map((dv) => (
              <div key={dv.id} className="spread" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span className="small"><b>{dv.label}</b> · set up {fmtDateTime(dv.created_at)}{dv.last_used ? ` · last used ${fmtDateTime(dv.last_used)}` : ''}</span>
                <button className="btn sm ghost danger" onClick={async () => { await api.post('pin_remove', { id: dv.id }); load(); toast('Removed') }}>Remove</button>
              </div>
            ))}
          </div>
        )}
        <p className="small muted" style={{ margin: 0 }}>Only use this on a device that is yours. Five wrong PINs switch it off, and then your password is needed. If a phone is lost, remove it here.</p>
      </div>
      {setting && <PinSetup onClose={() => setSetting(false)} onDone={() => { setSetting(false); setHas(true); load(); toast('PIN set up') }} />}
    </div>
  )
}

function PinSetup({ onClose, onDone }) {
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [pw, setPw] = useState('')
  const [label, setLabel] = useState(() => (/iPhone|Android/i.test(navigator.userAgent) ? 'My phone' : 'My laptop'))
  const [err, setErr] = useState('')
  const save = async () => {
    setErr('')
    if (!/^\d{4}$/.test(pin)) return setErr('Choose 4 digits')
    if (pin !== pin2) return setErr('The two PINs are different')
    try { const r = await api.post('pin_setup', { pin, label, confirm_password: pw }); setToken(r.token); onDone() } catch (e) { setErr(e.message) }
  }
  return (
    <Modal title="Set up a PIN" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save PIN</button></>}>
      <div className="form-grid">
        <label className="field">New 4-digit PIN<input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} autoComplete="off" /></label>
        <label className="field">Type it again<input type="password" inputMode="numeric" maxLength={4} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} autoComplete="off" /></label>
        <label className="field">Name this device<input value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        <label className="field">Your password, to confirm<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          {isDemo() && <span className="hint">Demo mode: any password works.</span>}</label>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Avoid easy PINs like 1234 or a birthday.</p>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}
