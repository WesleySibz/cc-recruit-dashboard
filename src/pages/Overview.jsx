import { useData } from '../App.jsx'
import { ACTIVE_STAGES, STAGES, complianceIssues, fullName, verificationSummary, daysSince, fmtDateTime } from '../lib.js'
import { useState } from 'react'
import { Bars, Icon, StageBadge, HelpTip, go } from '../components/ui.jsx'
import Desk from '../components/Desk.jsx'
import { GettingStarted, GmailWizard } from '../components/Setup.jsx'

export default function Overview() {
  const d = useData()
  const active = d.candidates.filter((c) => ACTIVE_STAGES.includes(c.stage) && !c.purged)
  const openVac = d.vacancies.filter((v) => v.status === 'open')
  const inVerification = active.filter((c) => c.stage === 'verification')
  const monthStart = new Date(); monthStart.setDate(1)
  const hiredMonth = d.candidates.filter((c) => c.stage === 'hired' && new Date(c.updated_at.replace(' ', 'T')) >= monthStart)

  const funnel = STAGES.filter((s) => ACTIVE_STAGES.includes(s.key) || s.key === 'hired')
    .map((s) => ({ ...s, n: d.candidates.filter((c) => c.stage === s.key).length }))

  const bySource = Object.entries(
    d.candidates.filter((c) => !c.purged).reduce((m, c) => ((m[c.source || 'Not recorded'] = (m[c.source || 'Not recorded'] || 0) + 1), m), {}),
  ).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)

  const hiresBySource = Object.entries(
    d.candidates.filter((c) => c.stage === 'hired').reduce((m, c) => ((m[c.source || 'Not recorded'] = (m[c.source || 'Not recorded'] || 0) + 1), m), {}),
  ).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)

  const alerts = d.candidates.flatMap((c) => complianceIssues(c, d.checks, d.retention, d.all.candidates).map((i) => ({ ...i, c })))
  const rank = { critical: 0, serious: 1, warning: 2 }
  alerts.sort((a, b) => rank[a.level] - rank[b.level])

  const waiting = active.filter((c) => daysSince(c.updated_at) >= 5).sort((a, b) => a.updated_at.localeCompare(b.updated_at))

  const inbox = d.inbox
  const [gmail, setGmail] = useState(false)
  const storageHigh = d.can('storage.manage') && d.storage && d.storage.percent >= d.storage.threshold
  return (
    <>
      {storageHigh && (
        <a href="#/settings#storage" className="alert warning" style={{ marginBottom: 16, color: 'inherit', textDecoration: 'none' }}>
          <Icon name="alert" /><span className="grow"><b>Storage is at {d.storage.percent}%</b>, past the {d.storage.threshold}% archive point.
            Open Settings → Storage on the laptop app to move older CVs onto the laptop.</span></a>
      )}
      <div className="page-head">
        <div>
          <h1>Good {greeting()}, {d.user.name.split(' ')[0]}</h1>
          <p>{d.store === 'all' ? `All stores (${d.activeStores.length})` : d.storeName(d.store)} · {new Date().toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div className="row">
          {d.can('inbox.manage') && inbox?.enabled && (
            <span className="small muted" title={inbox.last_result?.errors?.[0] || ''}>
              <Icon name="mail" width="14" height="14" style={{ verticalAlign: '-2px' }} /> CV inbox checked {inbox.last_run ? fmtDateTime(inbox.last_run) : 'never'}
              {inbox.last_result?.errors?.length ? ' · problem, see Settings' : ''}
            </span>
          )}
          {d.newFromEmail > 0 && <button className="btn" onClick={() => go('candidates?stage=applied')}>{d.newFromEmail} new from email</button>}
          {d.can('candidates.edit') && <button className="btn primary" onClick={() => go('candidates?new')}><Icon name="plus" />Add candidate</button>}
        </div>
      </div>

      <GettingStarted onGmail={() => setGmail(true)} />
      <Desk />
      {gmail && <GmailWizard onClose={() => setGmail(false)} />}

      {d.can('candidates.view') && <>
      <h2 style={{ margin: '24px 0 10px' }}>Recruitment</h2>
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Stat label="Open vacancies" value={openVac.length} note={`${d.vacancies.length} total roles`} />
        <Stat label="Active candidates" value={active.length} note={`${d.candidates.filter((c) => c.stage === 'applied').length} new, not yet screened`} />
        <Stat label="Awaiting verification" value={inVerification.length} note="ID, references, records" />
        <Stat label="Hired this month" value={hiredMonth.length} note={`${d.candidates.filter((c) => c.stage === 'hired').length} hired in total`} />
      </div>

      {d.store === 'all' && d.activeStores.length > 1 && (
        <div className="grid grid-3" style={{ marginBottom: 16 }}>
          {d.activeStores.map((s) => {
            const cs = d.all.candidates.filter((c) => c.store_id === s.id)
            const vs = d.all.vacancies.filter((v) => v.store_id === s.id && v.status === 'open')
            return (
              <button key={s.id} className="card card-pad store-card" style={{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer' }}
                onClick={() => d.setStore(String(s.id))}>
                <div className="spread"><h3>{s.name.replace('Cash Converters ', '')}</h3><span className="small muted">{s.phone || 'No phone set'}</span></div>
                <div className="store-stats">
                  <div><b>{vs.length}</b><span>Open roles</span></div>
                  <div><b>{cs.filter((c) => ACTIVE_STAGES.includes(c.stage)).length}</b><span>In pipeline</span></div>
                  <div><b>{cs.filter((c) => c.stage === 'hired').length}</b><span>Hired</span></div>
                </div>
              </button>
            )
          })}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><h2>Pipeline<HelpTip topic="pipeline" /></h2><a href="#/candidates" className="small">View all candidates</a></div>
        <div className="card-body">
          <div className="funnel">
            {funnel.map((s) => (
              <div key={s.key} style={{ cursor: 'pointer' }} onClick={() => go(`candidates?stage=${s.key}`)} title={`${s.label}: ${s.n}`}>
                <b>{s.n}</b><span>{s.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><h2>Where candidates come from<HelpTip topic="sources" /></h2></div>
          <div className="card-body"><Bars data={bySource} /></div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Hires by source<HelpTip topic="hires" /></h2></div>
          <div className="card-body">
            <Bars data={hiresBySource} />
            <p className="small muted" style={{ margin: '12px 0 0' }}>Shows which channels produce people who actually get hired, not just applications.</p>
          </div>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head"><h2>Needs attention<HelpTip topic="attention" /></h2><a href="#/compliance" className="small">Compliance</a></div>
          <div className="card-body stack" style={{ gap: 8 }}>
            {alerts.length === 0 && <div className="alert good"><Icon name="check" />No compliance issues. Nice.</div>}
            {alerts.slice(0, 6).map((a, i) => (
              <a key={i} href={`#/candidates/${a.c.id}`} className={`alert ${a.level}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                <Icon name="alert" /><span className="grow"><b>{fullName(a.c)}</b> — {a.text}</span>
              </a>
            ))}
            {alerts.length > 6 && <a href="#/compliance" className="small">+{alerts.length - 6} more</a>}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Waiting on you<HelpTip topic="waiting" /></h2><span className="small muted">No update in 5+ days</span></div>
          <div className="card-body">
            {waiting.length === 0 ? <div className="empty small">Everyone has been followed up.</div> : (
              <table><tbody>
                {waiting.slice(0, 6).map((c) => {
                  const v = verificationSummary(c.id, d.checks)
                  return (
                    <tr key={c.id} onClick={() => go(`candidates/${c.id}`)}>
                      <td className="name-cell"><b>{fullName(c)}</b><span>{d.vacancyTitle(c.vacancy_id)} · {d.storeName(c.store_id)}</span></td>
                      <td><StageBadge stage={c.stage} /></td>
                      <td className="small muted nowrap">{daysSince(c.updated_at)} days{c.stage === 'verification' ? ` · ${v.done}/${v.total}` : ''}</td>
                    </tr>
                  )
                })}
              </tbody></table>
            )}
          </div>
        </div>
      </div>
      </>}
    </>
  )
}

const Stat = ({ label, value, note }) => (
  <div className="card card-pad"><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></div>
)
function greeting() { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening' }
