import { useEffect, useState } from 'react'
import { api, isDemo } from '../api.js'
import { useData } from '../App.jsx'
import { useToast, Icon, Modal, ConfirmModal } from '../components/ui.jsx'
import { usePrefs, ACCENTS, DEFAULTS, TEXT_SIZES, effectiveTheme } from '../theme.js'
import InboxSettings from '../components/InboxSettings.jsx'
import StorageCard from '../components/StorageCard.jsx'
import { ScheduleSettings, GmailWizard } from '../components/Setup.jsx'
import { PinSettings } from '../components/Pin.jsx'
import { PushSettings } from '../components/Push.jsx'
import { JobBoardSettings } from '../components/Advertise.jsx'
import { ROLE_INFO, ROLE_ORDER, ONE_STORE_ROLES } from '../lib.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function Settings() {
  const d = useData()
  const [gmail, setGmail] = useState(false)
  useEffect(() => { // jump to #payday / #storage / #retention cards from links (also when already on Settings)
    const jump = () => {
    const id = window.location.hash.split('#')[2]
    if (id) setTimeout(() => {
      const el = document.getElementById(id)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('flash') // briefly highlight the card the link pointed to
      setTimeout(() => el.classList.remove('flash'), 2400)
    }, 300)
    }
    jump()
    window.addEventListener('hashchange', jump)
    return () => window.removeEventListener('hashchange', jump)
  }, [])
  return (
    <>
      <div className="page-head"><div><h1>Settings</h1>
        <p>{d.can('settings.business') ? 'Appearance, stores, logins, data retention and your password'
          : d.can('users.manage') ? 'Appearance, stores, logins and your password' : 'Appearance and your password'}</p></div></div>
      <div className="stack">
        <Appearance />
        {d.can('inbox.manage') && (
          <div className="card card-pad spread">
            <div><h2>Connect Gmail the easy way</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Three short steps, no technical settings. CVs then arrive by themselves.</p></div>
            <button className="btn primary big" onClick={() => setGmail(true)}><Icon name="mail" />{d.inbox?.enabled ? 'Reconnect Gmail' : 'Connect Gmail'}</button>
          </div>
        )}
        {gmail && <GmailWizard onClose={() => setGmail(false)} />}
        {d.can('pay.manage') && <ScheduleSettings />}
        {d.can('inbox.manage') && <InboxSettings />}
        {d.can('settings.business') && <JobBoardSettings api={api} />}
        {d.can('stores.manage') && <Stores />}
        {d.can('users.manage') && <Users />}
        {d.can('storage.manage') && <StorageCard />}
        <div className="grid grid-2">
          {d.can('settings.business') && <Retention />}
          <ChangePassword />
          <PinSettings />
          <PushSettings />
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- stores
function Stores() {
  const d = useData()
  const toast = useToast()
  const [edit, setEdit] = useState(null)
  const [del, setDel] = useState(null)
  const [err, setErr] = useState('')
  const counts = (id) => ({
    c: d.all.candidates.filter((c) => c.store_id === id).length,
    v: d.all.vacancies.filter((v) => v.store_id === id).length,
    u: (d.users || []).filter((u) => u.store_id === id).length,
  })
  const setActive = async (s, active) => {
    setErr('')
    try { await api.post('store_active', { id: s.id, active }); await d.reload(); toast(active ? 'Store restored' : 'Store archived') }
    catch (e) { setErr(e.message) }
  }
  const sorted = [...d.stores].sort((a, b) => Number(b.active ?? 1) - Number(a.active ?? 1) || a.name.localeCompare(b.name))
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Stores</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Add a new branch, update contact details, or archive one that closed or was sold</p></div>
        <button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" />Add store</button>
      </div>
      <div className="card-body table-wrap">
        <table className="static">
          <thead><tr><th>Store</th><th>Contact</th><th>Records</th><th>Status</th><th /></tr></thead>
          <tbody>
            {sorted.map((s) => {
              const n = counts(s.id)
              const active = Number(s.active ?? 1) === 1
              return (
                <tr key={s.id} style={active ? undefined : { opacity: .65 }}>
                  <td className="name-cell"><b>{s.name}</b><span>{s.address || 'No address'}</span></td>
                  <td className="small">{s.phone || '—'}<br /><span className="muted">{s.email || ''}</span></td>
                  <td className="small nowrap">{n.c} candidates · {n.v} roles{n.u ? ` · ${n.u} login${n.u > 1 ? 's' : ''}` : ''}</td>
                  <td>{active ? <span className="badge good">Active</span> : <span className="badge">Archived</span>}</td>
                  <td>
                    <div className="row" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      <button className="btn sm" onClick={() => setEdit(s)}>Edit</button>
                      {active
                        ? <button className="btn sm" onClick={() => setActive(s, 0)}>Archive</button>
                        : <button className="btn sm" onClick={() => setActive(s, 1)}>Restore</button>}
                      <button className="btn sm ghost danger" aria-label={`Delete ${s.name}`} onClick={() => setDel({ s, n })}><Icon name="trash" /></button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {err && <div className="error" role="alert" style={{ marginTop: 10 }}>{err}</div>}
        <p className="small muted" style={{ margin: '12px 0 0' }}>
          <b>Archive</b> hides a store from forms and closes its open roles but keeps every record, so you can still meet POPIA and
          labour-law requests. <b>Delete</b> only works on an empty store, for example one added by mistake.
        </p>
      </div>
      {edit && <StoreForm s={edit} onClose={() => setEdit(null)} />}
      {del && (
        <ConfirmModal title={`Delete ${del.s.name}`} confirmLabel="Delete store" needPassword onClose={() => setDel(null)}
          onConfirm={async (pw) => { await api.post('store_delete', { id: del.s.id, confirm_password: pw }); await d.reload(); setDel(null); toast('Store deleted') }}>
          {del.n.c || del.n.v || del.n.u
            ? <div className="alert warning"><Icon name="alert" /><span className="grow">This store still has {del.n.c} candidate(s), {del.n.v} vacancy(ies) and {del.n.u} login(s).
              It can’t be deleted. <b>Archive</b> it instead so the records are kept.</span></div>
            : <p style={{ margin: 0 }}>This store has no candidates, vacancies or logins. Delete it permanently?</p>}
        </ConfirmModal>
      )}
    </div>
  )
}

function StoreForm({ s, onClose }) {
  const d = useData()
  const toast = useToast()
  const [f, setF] = useState({ name: s.name || 'Cash Converters ', phone: s.phone || '', email: s.email || '', address: s.address || '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    setErr('')
    if (f.name.trim().length < 2) return setErr('Enter the store name')
    if (f.email && !EMAIL_RE.test(f.email)) return setErr('Store email looks wrong')
    setBusy(true)
    try { await api.post('store_save', { ...f, id: s.id }); await d.reload(); toast(s.id ? 'Store saved' : 'Store added'); onClose() }
    catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={s.id ? `Edit ${s.name}` : 'Add store'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{s.id ? 'Save' : 'Add store'}</button></>}>
      <div className="form-grid">
        <label className="field full">Store name<input value={f.name} onChange={set('name')} placeholder="Cash Converters Midrand" /></label>
        <label className="field">Phone<input type="tel" value={f.phone} onChange={set('phone')} /></label>
        <label className="field">Email<input type="email" value={f.email} onChange={set('email')} /></label>
        <label className="field full">Address<input value={f.address} onChange={set('address')} /></label>
      </div>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}

// ----------------------------------------------------------------- users
function Users() {
  const d = useData()
  const toast = useToast()
  const [edit, setEdit] = useState(null)
  const [del, setDel] = useState(null)
  const [err, setErr] = useState('')
  const users = d.users || []
  const setActive = async (u, active) => {
    setErr('')
    try { await api.post('user_active', { id: u.id, active }); await d.reload(); toast(active ? 'Login enabled' : 'Login disabled') }
    catch (e) { setErr(e.message) }
  }
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Logins</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Everyone gets their own login that only shows what their job needs</p></div>
        <button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" />Add login</button>
      </div>
      <div className="card-body table-wrap">
        <table className="static">
          <thead><tr><th>Name</th><th>Role</th><th>Access</th><th>Status</th><th /></tr></thead>
          <tbody>
            {users.map((u) => {
              const me = u.id === d.user.id
              const active = Number(u.active ?? 1) === 1
              // Admin logins can only be changed by IT support; the owner may still switch one off in an emergency.
              const locked = u.role === 'admin' && d.user.role !== 'admin'
              const access = u.role === 'area_manager' ? (u.stores || []).map(d.storeName).join(', ') || 'No stores yet'
                : ONE_STORE_ROLES.includes(u.role) ? d.storeName(u.store_id) : ROLE_INFO[u.role]?.access
              return (
                <tr key={u.id} style={active ? undefined : { opacity: .65 }}>
                  <td className="name-cell"><b>{u.name}{me ? ' (you)' : ''}</b><span>{u.email}</span></td>
                  <td>{ROLE_INFO[u.role]?.label || u.role}</td>
                  <td className="small">{access}</td>
                  <td>{active ? <span className="badge good">Active</span> : <span className="badge">Disabled</span>}</td>
                  <td>
                    <div className="row" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      {!locked && <button className="btn sm" onClick={() => setEdit(u)}>Edit</button>}
                      {!me && (active
                        ? <button className="btn sm" onClick={() => setActive(u, 0)}>Disable</button>
                        : !locked && <button className="btn sm" onClick={() => setActive(u, 1)}>Enable</button>)}
                      {!me && !locked && <button className="btn sm ghost danger" aria-label={`Delete ${u.name}`} onClick={() => setDel(u)}><Icon name="trash" /></button>}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {err && <div className="error" role="alert" style={{ marginTop: 10 }}>{err}</div>}
        <p className="small muted" style={{ margin: '12px 0 0' }}>
          When someone leaves, <b>Disable</b> their login straight away. It takes effect on their next click. Their actions stay in the audit log under their name.
          Managers and assistants only see their own store, and can’t see pay, settings or the audit log, or export or delete personal data.
          {d.user.role !== 'admin' && ' IT support (admin) logins can only be added or changed by IT support.'}
        </p>
      </div>
      {edit && <UserForm u={edit} onClose={() => setEdit(null)} />}
      {del && (
        <ConfirmModal title={`Delete login for ${del.name}`} confirmLabel="Delete login" needPassword onClose={() => setDel(null)}
          onConfirm={async (pw) => { await api.post('user_delete', { id: del.id, confirm_password: pw }); await d.reload(); setDel(null); toast('Login deleted') }}>
          <p style={{ margin: 0 }}>{del.email} will no longer be able to sign in. Usually <b>Disable</b> is better. It keeps their name on the history of what they did.</p>
        </ConfirmModal>
      )}
    </div>
  )
}

function UserForm({ u, onClose }) {
  const d = useData()
  const toast = useToast()
  const [f, setF] = useState({ name: u.name || '', email: u.email || '', role: u.role || 'manager', store_id: u.store_id || d.activeStores[0]?.id || '', stores: u.stores || [], password: '' })
  // Only IT support sees the admin option.
  const roles = ROLE_ORDER.filter((r) => r !== 'admin' || d.user.role === 'admin')
  const self = u.id === d.user.id
  const toggleStore = (id) => setF({ ...f, stores: f.stores.includes(id) ? f.stores.filter((x) => x !== id) : [...f.stores, id] })
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    setErr('')
    if (!f.name.trim() || !EMAIL_RE.test(f.email)) return setErr('Enter a name and a valid email')
    if (!u.id && f.password.length < 10) return setErr('Set a starting password of at least 10 characters')
    if (f.password && f.password.length < 10) return setErr('Password must be at least 10 characters')
    if (f.role === 'area_manager' && f.stores.length === 0) return setErr('Tick the stores this area manager looks after')
    if (!pw && !isDemo()) return setErr('Enter your own password to confirm')
    setBusy(true)
    try {
      await api.post('user_save', { ...f, id: u.id, store_id: ONE_STORE_ROLES.includes(f.role) ? Number(f.store_id) : null,
        stores: f.role === 'area_manager' ? f.stores : [], confirm_password: pw })
      await d.reload(); toast(u.id ? 'Login saved' : 'Login added'); onClose()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={u.id ? `Edit ${u.name}` : 'Add login'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{u.id ? 'Save' : 'Add login'}</button></>}>
      <div className="form-grid">
        <label className="field">Name<input value={f.name} onChange={set('name')} /></label>
        <label className="field">Email (used to sign in)<input type="email" value={f.email} onChange={set('email')} autoComplete="off" /></label>
        <label className="field">Role
          <select value={f.role} onChange={set('role')} disabled={self}>
            {roles.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}
          </select>
          {self && <span className="hint">You can’t change your own role.</span>}
        </label>
        {ONE_STORE_ROLES.includes(f.role) && (
          <label className="field">Store
            <select value={f.store_id} onChange={set('store_id')}>{d.activeStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
        )}
        <p className="small muted full" style={{ margin: 0 }}>{ROLE_INFO[f.role]?.help}</p>
        {f.role === 'area_manager' && (
          <fieldset className="field full" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ marginBottom: 6 }}>Stores they look after</legend>
            <div className="row" style={{ gap: 14 }}>
              {d.activeStores.map((s) => (
                <label key={s.id} className="row" style={{ gap: 6 }}>
                  <input type="checkbox" checked={f.stores.includes(s.id)} onChange={() => toggleStore(s.id)} />{s.name.replace('Cash Converters ', '')}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <label className="field full">{u.id ? 'Reset password (leave blank to keep)' : 'Starting password'}
          <input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" />
          <span className="hint">At least 10 characters. Give it to them in person and ask them to change it under Settings.</span>
        </label>
        <label className="field full">Your password, to confirm
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          {isDemo() && <span className="hint">Demo mode: any password works.</span>}
        </label>
      </div>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}

// ------------------------------------------------------ retention & password
function Retention() {
  const d = useData()
  const toast = useToast()
  const [months, setMonths] = useState(d.retention)
  const [cycle, setCycle] = useState(d.settings.review_cycle_months || 6)
  const save = async () => { await api.post('settings_save', { retention_months: months, review_cycle_months: cycle }); await d.reload(); toast('Saved') }
  return (
    <div className="card" id="retention">
      <div className="card-head"><h2>Retention &amp; review cycle</h2></div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <p className="small muted" style={{ margin: 0 }}>How long to keep unsuccessful candidates before they are flagged for deletion. 6–12 months is common practice. Don’t keep them longer than you have a real reason to.</p>
        <label className="field">Months
          <select value={months} onChange={(e) => setMonths(Number(e.target.value))}>{[3, 6, 12, 18, 24].map((m) => <option key={m} value={m}>{m} months</option>)}</select>
        </label>
        <label className="field">Review employees every <span className="hint">Probation reviews are always due 3 months after the start date</span>
          <select value={cycle} onChange={(e) => setCycle(Number(e.target.value))}>{[3, 6, 12].map((m) => <option key={m} value={m}>{m} months</option>)}</select>
        </label>
        <button className="btn primary" style={{ justifySelf: 'start' }} onClick={save}>Save</button>
      </div>
    </div>
  )
}

function ChangePassword() {
  const toast = useToast()
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [pwErr, setPwErr] = useState('')
  const changePw = async (e) => {
    e.preventDefault(); setPwErr('')
    if (pw.next.length < 10) return setPwErr('Use at least 10 characters')
    if (pw.next !== pw.confirm) return setPwErr('New passwords do not match')
    try { await api.post('password', { current: pw.current, next: pw.next }); setPw({ current: '', next: '', confirm: '' }); toast('Password changed') }
    catch (x) { setPwErr(x.message) }
  }
  return (
    <div className="card">
      <div className="card-head"><h2>Change password</h2></div>
      <form className="card-body stack" style={{ gap: 12 }} onSubmit={changePw}>
        {isDemo() && <p className="small muted" style={{ margin: 0 }}>Not used in demo mode.</p>}
        <label className="field">Current password<input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></label>
        <label className="field">New password<input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></label>
        <label className="field">Confirm new password<input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></label>
        {pwErr && <span className="error">{pwErr}</span>}
        <button className="btn primary" style={{ justifySelf: 'start' }}>Change password</button>
      </form>
    </div>
  )
}

// ------------------------------------------------------------ appearance
function Appearance() {
  const [p, set] = usePrefs()
  const dark = effectiveTheme(p) === 'dark'
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Appearance</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Saved on this device only</p></div>
        <button className="btn sm" onClick={() => set(DEFAULTS)}>Reset</button>
      </div>
      <div className="card-body grid grid-3">
        <div className="stack" style={{ gap: 8 }}>
          <h3>Theme</h3>
          <div className="seg" role="radiogroup" aria-label="Theme">
            {[['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => (
              <button key={k} role="radio" aria-checked={p.theme === k} className={p.theme === k ? 'on' : ''} onClick={() => set({ theme: k })}>{l}</button>
            ))}
          </div>
          <span className="small muted">“Match device” follows the phone or PC setting, so it goes dark at night if the device does.</span>
          <h3 style={{ marginTop: 8 }}>Text size</h3>
          <div className="seg" role="radiogroup" aria-label="Text size">
            {TEXT_SIZES.map((t) => (
              <button key={t.key} role="radio" aria-checked={(p.textSize || 'normal') === t.key} className={(p.textSize || 'normal') === t.key ? 'on' : ''}
                style={{ fontSize: `${t.scale * 0.85}rem` }} onClick={() => set({ textSize: t.key })}>{t.label}</button>
            ))}
          </div>
          <button type="button" className="btn sm" style={{ justifySelf: 'start', marginTop: 8 }} onClick={() => { localStorage.removeItem('cc-tour-done'); window.location.hash = '#/overview'; window.dispatchEvent(new Event('cc-tour')) }}>Take the tour again</button>
        </div>
        <div className="stack" style={{ gap: 8 }}>
          <div className="spread"><h3>Brightness</h3><span className="small muted">{p.brightness}%</span></div>
          <input type="range" min="70" max="110" step="5" value={p.brightness} aria-label="Brightness"
            onChange={(e) => set({ brightness: Number(e.target.value) })} />
          <div className="spread small muted"><span>Dimmer</span><button className="btn ghost sm" onClick={() => set({ brightness: 100 })}>100%</button><span>Brighter</span></div>
        </div>
        <div className="stack" style={{ gap: 8 }}>
          <h3>Accent colour</h3>
          <div className="swatches" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((a) => (
              <button key={a.key} role="radio" aria-checked={p.accent === a.key} aria-label={a.label} title={a.label}
                className={`swatch ${p.accent === a.key ? 'on' : ''}`}
                style={{ background: dark ? a.dark : a.light, color: dark || a.key === 'cc' ? '#0b0b0c' : '#fff' }}
                onClick={() => set({ accent: a.key })}>
                {p.accent === a.key && <Icon name="check" />}
              </button>
            ))}
          </div>
          <span className="small muted">{ACCENTS.find((a) => a.key === p.accent)?.label}. Used for buttons, links, charts and highlights.</span>
        </div>
      </div>
    </div>
  )
}
