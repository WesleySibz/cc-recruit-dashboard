import { useEffect, useState } from 'react'
import { api, isDemo } from '../api.js'
import { fmtDateTime } from '../lib.js'
import { Icon, useToast } from './ui.jsx'

// Phone / laptop notifications (Web Push). On iPhone this needs iOS 16.4+ and the app opened from
// the Home Screen icon. Apple only allows web notifications for installed web apps.
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
const installed = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const keyBytes = (b64u) => Uint8Array.from(atob(b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64u.length % 4)) % 4)), (c) => c.charCodeAt(0))

export function PushSettings() {
  const toast = useToast()
  const [sub, setSub] = useState(null)
  const [devices, setDevices] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const load = () => api.get('push_devices').then((r) => setDevices(r.devices)).catch(() => {})
  useEffect(() => {
    load()
    if (supported()) navigator.serviceWorker.getRegistration().then((reg) => reg?.pushManager.getSubscription()).then((s) => setSub(s || null)).catch(() => {})
  }, [])

  const turnOn = async () => {
    setErr(''); setBusy(true)
    try {
      if (isDemo()) throw new Error('Notifications work once the dashboard is on your Hostinger site.')
      if (Notification.permission === 'denied') throw new Error('Notifications are blocked for this site. Allow them in your phone or browser settings, then try again.')
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications were not allowed.')
      const reg = await navigator.serviceWorker.ready
      const { key } = await api.get('push_key')
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
      const label = isIOS ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Computer'
      await api.post('push_subscribe', { ...s.toJSON(), label })
      setSub(s); load(); toast('Notifications are on')
      await api.post('push_test')
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const turnOff = async () => {
    await api.post('push_unsubscribe', { endpoint: sub.endpoint }).catch(() => {})
    await sub.unsubscribe().catch(() => {})
    setSub(null); load(); toast('Notifications off on this device')
  }

  return (
    <div className="card" id="notifications">
      <div className="card-head"><div><h2>Phone notifications</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Pay-day reminders, the monthly report and new applications on your lock screen. Free.</p></div>
        {sub && <span className="badge good"><Icon name="check" />On here</span>}</div>
      <div className="card-body stack" style={{ gap: 10 }}>
        {!supported() && !isIOS && <p className="small muted" style={{ margin: 0 }}>This browser can’t show notifications. Use Chrome, Edge or Safari.</p>}
        {isIOS && !installed() && (
          <div className="help-box">
            <b>On iPhone, two quick steps first</b>
            <ol className="small" style={{ margin: '6px 0 0', paddingLeft: 20 }}>
              <li>In Safari, tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b>.</li>
              <li>Open Recruitment Desk from the new icon, come back to this page and tap <b>Turn on notifications</b>.</li>
            </ol>
            <p className="small muted" style={{ margin: '6px 0 0' }}>Needs iOS 16.4 or newer (Settings → General → About).</p>
          </div>
        )}
        {supported() && (sub
          ? <div className="row"><button className="btn" onClick={() => api.post('push_test').then(() => toast('Test sent'))}>Send a test</button><button className="btn ghost" onClick={turnOff}>Turn off here</button></div>
          : <button className="btn primary" style={{ justifySelf: 'start' }} disabled={busy} onClick={turnOn}>{busy ? 'Turning on…' : 'Turn on notifications'}</button>)}
        {err && <div className="error" role="alert">{err}</div>}
        {devices.length > 0 && (
          <div>
            <div className="small muted" style={{ marginBottom: 4 }}>Devices getting notifications</div>
            {devices.map((dv) => <div key={dv.id} className="small" style={{ padding: '4px 0' }}><b>{dv.label}</b> · since {fmtDateTime(dv.created_at)}{dv.last_ok ? ` · last delivered ${fmtDateTime(dv.last_ok)}` : ''}</div>)}
          </div>
        )}
        <p className="small muted" style={{ margin: 0 }}>Lock-screen messages never show candidates’ or staff names, only the role and store. Details open inside the app.</p>
      </div>
    </div>
  )
}
