import { useCallback, useEffect, useMemo, useRef, useState, createContext, useContext } from 'react'
import { api, isDemo } from './api.js'
import { resetDemo } from './demo.js'
import { complianceIssues, reviewDue, permsOf, ROLE_INFO, ROLE_ORDER } from './lib.js'
import { usePrefs, effectiveTheme } from './theme.js'
import { Icon, useRoute, ToastProvider } from './components/ui.jsx'
import Login from './pages/Login.jsx'
import Overview from './pages/Overview.jsx'
import Candidates from './pages/Candidates.jsx'
import CandidateDetail from './pages/CandidateDetail.jsx'
import Vacancies from './pages/Vacancies.jsx'
import Compliance from './pages/Compliance.jsx'
import Settings from './pages/Settings.jsx'
import Reports from './pages/Reports.jsx'
import Employees from './pages/Employees.jsx'
import EmployeeDetail from './pages/EmployeeDetail.jsx'
import System from './pages/System.jsx'
import CalendarPage from './pages/CalendarPage.jsx'
import PayDay from './pages/PayDay.jsx'
import { Bell, VerseCorner } from './components/Desk.jsx'
import Tour from './components/Tour.jsx'
import { pinToken } from './components/Pin.jsx'

const DataCtx = createContext(null)
export const useData = () => useContext(DataCtx)

export default function App() {
  const [user, setUser] = useState(undefined)
  useEffect(() => {
    api.get('me').then((r) => setUser(r.user)).catch(() => setUser(null))
  }, [])
  if (user === undefined) return <div className="login-wrap muted">Loading…</div>
  if (!user) return <Login onLogin={setUser} />
  return <ToastProvider><Dashboard user={user} onLogout={() => setUser(null)} /></ToastProvider>
}

function Dashboard({ user, onLogout }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [store, setStore] = useState(() => { try { return localStorage.getItem('cc-store') || 'all' } catch { return 'all' } })
  const [menu, setMenu] = useState(false)
  const route = useRoute()
  const [prefs, setPrefs] = usePrefs()
  const dark = effectiveTheme(prefs) === 'dark'

  // Desk layout, verse settings etc. are stored on the server per user, so laptop and phone match.
  const [deskPrefs, setDeskPrefs] = useState(null)
  const prefsRef = useRef({})
  useEffect(() => {
    if (data && deskPrefs === null) { const p = data.prefs && !Array.isArray(data.prefs) ? data.prefs : {}; prefsRef.current = p; setDeskPrefs(p) }
  }, [data, deskPrefs])
  const setPrefsLocal = useCallback((patch) => { prefsRef.current = { ...prefsRef.current, ...patch }; setDeskPrefs(prefsRef.current) }, [])
  const savePrefs = useCallback((patch) => {
    setPrefsLocal(patch)
    return api.post('prefs_save', { prefs: prefsRef.current }).catch(() => {})
  }, [setPrefsLocal])
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  const [storage, setStorage] = useState(null)
  useEffect(() => { if (permsOf(user).some((p) => p === 'storage.manage' || p === 'system')) api.get('storage_stats').then(setStorage).catch(() => {}) }, [user])
  const reload = useCallback(() => api.get('bootstrap').then(setData).catch((e) => {
    if (e.status === 401) onLogout(); else setError(e.message)
  }), [onLogout])
  useEffect(() => { reload() }, [reload])
  useEffect(() => { try { localStorage.setItem('cc-store', store) } catch { /* ignore */ } }, [store])
  useEffect(() => setMenu(false), [route.join('/')])

  // What this login may do comes from the server (see ROLE_INFO in lib.js for the roles).
  const perms = permsOf(user)
  const can = useCallback((p) => perms.includes(p), [perms.join()])
  const isOwner = user.role === 'owner'
  const ctx = useMemo(() => {
    if (!data) return null
    // The server only sends the stores this login may see.
    const activeStores = data.stores.filter((s) => Number(s.active ?? 1) === 1)
    // One store (a manager or assistant) is locked to it; an archived or deleted selection falls back to all.
    const effStore = activeStores.length === 1 ? String(activeStores[0].id)
      : store !== 'all' && !activeStores.some((s) => String(s.id) === store) ? 'all' : store
    const inStore = (x) => effStore === 'all' || String(x.store_id) === effStore
    const candidates = data.candidates.filter(inStore)
    const vacancies = data.vacancies.filter(inStore)
    const storeName = (id) => data.stores.find((s) => s.id === Number(id))?.name.replace('Cash Converters ', '') ?? '—'
    const vacancyTitle = (id) => data.vacancies.find((v) => v.id === Number(id))?.title ?? 'General application'
    const retention = data.settings.retention_months
    const issueCount = candidates.reduce((n, c) => n + complianceIssues(c, data.checks, retention, data.candidates).length, 0)
    const newFromEmail = candidates.filter((c) => c.origin === 'email' && c.stage === 'applied').length
    const reviewsDue = (data.employees || []).filter((e) => effStore === 'all' || String(e.store_id) === effStore)
      .filter((e) => reviewDue(e, data.reviews || [], data.settings.review_cycle_months || 6)?.overdue).length
    const storeList = activeStores.map((s) => s.name.replace('Cash Converters ', '')).join(' · ')
    return {
      ...data, all: data, candidates, vacancies, store: effStore, setStore, storeName, vacancyTitle, retention, issueCount,
      reload, user, isOwner, can, activeStores, storeList, newFromEmail, reviewsDue, storage,
      prefs: deskPrefs || {}, savePrefs, setPrefsLocal,
    }
  }, [data, store, reload, user, isOwner, can, storage, deskPrefs, savePrefs, setPrefsLocal])

  const logout = async () => { await api.post('logout', {}).catch(() => {}); onLogout() }

  if (error) return <div className="login-wrap"><div className="card card-pad"><p className="error">{error}</p><button className="btn" onClick={() => location.reload()}>Retry</button></div></div>
  if (!ctx) return <div className="login-wrap muted">Loading dashboard…</div>

  const [page, id] = route
  const { storeList } = ctx
  // Each page with the permission it needs; pages a role can't use are left out of the menu.
  const nav = [
    ['overview', 'home', 'Overview', null],
    ['candidates', 'users', 'Candidates', 'candidates.view'],
    ['vacancies', 'briefcase', 'Vacancies', 'vacancies.manage'],
    ['employees', 'id', 'Employees', 'employees.view'],
    ['payday', 'wallet', 'Pay day', 'pay.view'],
    ['calendar', 'calendar', 'Calendar', null],
    ['reports', 'chart', 'Reports', can('reports.view') ? 'reports.view' : 'reports.monthly'],
    ['compliance', 'shield', 'Compliance', 'compliance.view'],
    ['system', 'server', 'System', 'system'],
    ['settings', 'settings', 'Settings', null],
  ].filter((n) => !n[3] || can(n[3]))
  const allowed = (key) => nav.some((n) => n[0] === key)
  let body
  if (page === 'candidates' && id && allowed('candidates')) body = <CandidateDetail id={Number(id)} />
  else if (page === 'candidates' && allowed('candidates')) body = <Candidates />
  else if (page === 'vacancies' && allowed('vacancies')) body = <Vacancies />
  else if (page === 'employees' && id && allowed('employees')) body = <EmployeeDetail id={Number(id)} />
  else if (page === 'employees' && allowed('employees')) body = <Employees />
  else if (page === 'payday' && allowed('payday')) body = <PayDay />
  else if (page === 'calendar') body = <CalendarPage />
  else if (page === 'reports' && allowed('reports')) body = <Reports />
  else if (page === 'compliance' && allowed('compliance')) body = <Compliance />
  else if (page === 'system' && allowed('system')) body = <System />
  else if (page === 'settings') body = <Settings />
  else body = <Overview />

  return (
    <DataCtx.Provider value={ctx}>
      {!online && <div className="offline-banner" role="status">You’re offline. You can look around, but changes can’t be saved until the signal is back.</div>}
      {/* Grey strip + yellow band, shown only in the Cash Converters theme (see styles.css). */}
      <div className="cc-head">
        <div className="topbar">
          <span><b>Cash Converters</b> {storeList}</span>
          <span>Private · POPIA protected</span>
        </div>
        <div className="brandbar">
          <a href="#/overview" className="brand" style={{ textDecoration: 'none' }}>
            <div className="brand-mark">CC</div>
            <div><div className="brand-name">Recruitment Desk</div><div className="brand-sub">{storeList}</div></div>
          </a>
          {can('candidates.view') ? <form className="brand-search" role="search" onSubmit={(e) => {
            e.preventDefault()
            const q = String(new FormData(e.currentTarget).get('q') || '').trim()
            window.location.hash = '#/candidates' + (q ? '?q=' + encodeURIComponent(q) : '')
          }}>
            <Icon name="users" />
            <input name="q" type="search" placeholder="Search candidates by name, ID number or phone…" aria-label="Search candidates" />
          </form> : <span style={{ flex: 1 }} />}
          <StorePicker className="brand-store" />
          <Bell />
        </div>
      </div>
      {isDemo() && (
        <div className="demo-banner">
          <b>Demo mode</b> — sample data stored in this browser only. Do not enter real candidate information here.
          <label className="row" style={{ gap: 6 }}>View as
            <select value={user.role} onChange={async (e) => { await api.post('demo_view_as', { role: e.target.value }); location.reload() }} aria-label="View the demo as">
              {ROLE_ORDER.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}
            </select>
          </label>
          <button className="btn sm" onClick={() => { resetDemo(); location.reload() }}>Reset sample data</button>
        </div>
      )}
      <div className="mobile-bar">
        <button className="btn ghost sm" onClick={() => setMenu(true)} aria-label="Open menu"><Icon name="menu" /></button>
        <b>Recruitment Desk</b>
        <span style={{ marginLeft: 'auto' }}><Bell /></span>
      </div>
      <div className="shell">
        <aside className={`sidebar ${menu ? 'open' : ''}`}>
          <div className="brand side-brand">
            <div className="brand-mark">CC</div>
            <div><div className="brand-name">Recruitment Desk</div><div className="brand-sub">{storeList}</div></div>
          </div>
          <label className="field side-store" style={{ padding: '0 8px 12px' }}>
            <span className="hint">Showing</span>
            <StorePicker />
          </label>
          <nav className="nav">
            {nav.map(([key, icon, label]) => (
              <a key={key} href={`#/${key}`} className={page === key || (!page && key === 'overview') ? 'active' : ''}>
                <Icon name={icon} />{label}
                {key === 'compliance' && ctx.issueCount > 0 && <span className="count">{ctx.issueCount}</span>}
                {key === 'candidates' && ctx.newFromEmail > 0 && <span className="count info" title="New CVs from email waiting for you">{ctx.newFromEmail}</span>}
                {key === 'employees' && ctx.reviewsDue > 0 && <span className="count warn" title="Reviews overdue">{ctx.reviewsDue}</span>}
              </a>
            ))}
          </nav>
          <div className="sidebar-foot">
            <span className="muted">Signed in as <b style={{ color: 'var(--fg)' }}>{user.name}</b><br /><span className="small">{ROLE_INFO[user.role]?.label || user.role}</span></span>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn sm" onClick={logout} style={{ flex: 1 }} title={pinToken() ? 'Lock the app. Open it again with your PIN' : 'Sign out'}>
                <Icon name="logout" />{pinToken() ? 'Lock' : 'Sign out'}</button>
              <button className="btn sm" onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })}
                aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}>
                <Icon name={dark ? 'sun' : 'moon'} />
              </button>
            </div>
          </div>
        </aside>
        {menu && <div className="modal-back" style={{ zIndex: 35, background: 'rgb(0 0 0 / .3)' }} onClick={() => setMenu(false)} />}
        <main className="main">{body}</main>
        <VerseCorner />
        <Tour />
      </div>
    </DataCtx.Provider>
  )
}

/** Store filter. Logins with several stores pick one or all; a one-store login just sees its name. */
function StorePicker({ className }) {
  const d = useData()
  if (d.activeStores.length < 2) return <span className={className} style={{ display: 'inline-flex', alignItems: 'center', padding: '0 12px' }}>{d.activeStores[0] ? d.storeName(d.activeStores[0].id) : ''}</span>
  return (
    <select className={className} value={d.store} onChange={(e) => d.setStore(e.target.value)} aria-label="Store">
      <option value="all">All stores ({d.activeStores.length})</option>
      {d.activeStores.map((s) => <option key={s.id} value={String(s.id)}>{s.name.replace('Cash Converters ', '')}</option>)}
    </select>
  )
}
