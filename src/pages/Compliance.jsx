import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import { complianceIssues, fullName, fmtDateTime } from '../lib.js'
import { Icon, LevelBadge, go } from '../components/ui.jsx'

const RULES = [
  ['POPIA — consent & purpose (s11, s13, s18)', 'Only collect a CV with the candidate’s knowledge and consent, tell them why you need it and who you will contact for references and checks. Recorded on every candidate.'],
  ['POPIA — retention (s14)', 'Don’t keep information longer than needed. Unsuccessful and withdrawn candidates are flagged here once the retention period passes, so you can purge them.'],
  ['POPIA — security (s19)', 'CVs are stored privately behind a password, never in a public folder. Every action is written to the audit log below.'],
  ['POPIA — access & deletion (s23, s24)', 'A candidate can ask what you hold or ask for deletion. Use Export or Purge on their profile.'],
  ['Employment Equity Act (s6, s7)', 'No unfair discrimination in hiring. Record job-related reasons when declining someone. Medical or psychometric testing is limited by law.'],
  ['Immigration Act (s38, s49)', 'Foreign nationals need a valid work permit before they start. Keep a copy on file.'],
  ['Criminal & credit checks', 'Only with the candidate’s written consent, and only where relevant to the job (e.g. handling cash, goods or loans).'],
  ['Second-Hand Goods Act', 'Dealers must keep proper records and act honestly. Verified identity and clean records for staff who buy and value goods protect the licence.'],
]

export default function Compliance() {
  const d = useData()
  const [audit, setAudit] = useState(null)
  useEffect(() => { if (d.can('audit.view')) api.get('audit').then((r) => setAudit(r.rows)).catch(() => setAudit([])) }, [d.can])
  const rows = d.candidates.flatMap((c) => complianceIssues(c, d.checks, d.retention, d.all.candidates).map((i) => ({ ...i, c })))
  const rank = { critical: 0, serious: 1, warning: 2 }
  rows.sort((a, b) => rank[a.level] - rank[b.level])
  const consented = d.candidates.filter((c) => !c.purged && Number(c.consent_given)).length
  const live = d.candidates.filter((c) => !c.purged).length

  return (
    <>
      <div className="page-head"><div><h1>Compliance</h1><p>POPIA, fair hiring and verification — at a glance</p></div></div>
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <div className="card card-pad"><div className="stat-label">Open issues</div><div className="stat-value">{rows.length}</div><div className="stat-note">{rows.filter((r) => r.level === 'critical').length} critical</div></div>
        <div className="card card-pad"><div className="stat-label">Consent recorded</div><div className="stat-value">{live ? Math.round((consented / live) * 100) : 100}%</div><div className="stat-note">{consented} of {live} candidates</div></div>
        <div className="card card-pad"><div className="stat-label">Retention period</div><div className="stat-value">{d.retention} mo</div><div className="stat-note">{d.can('settings.business') ? <a href="#/settings#retention">Change in settings</a> : 'Set by the owner'}</div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><h2>Issues to resolve</h2></div>
        <div className="card-body">
          {rows.length === 0 ? <div className="alert good"><Icon name="check" />Everything is in order.</div> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Candidate</th><th>Store</th><th>Issue</th></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={i} onClick={() => go(`candidates/${r.c.id}`)}>
                  <td className="name-cell"><b>{fullName(r.c)}</b><span>{d.vacancyTitle(r.c.vacancy_id)}</span></td>
                  <td>{d.storeName(r.c.store_id)}</td>
                  <td><LevelBadge level={r.level}>{r.text}</LevelBadge></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head"><h2>The rules this dashboard follows</h2></div>
          <div className="card-body stack" style={{ gap: 12 }}>
            {RULES.map(([t, b]) => <div key={t}><h3>{t}</h3><p className="small muted" style={{ margin: '2px 0 0' }}>{b}</p></div>)}
            <p className="small muted" style={{ margin: 0, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              This is practical guidance, not legal advice. Confirm your policies with an HR or labour-law advisor and your franchise’s Information Officer.</p>
          </div>
        </div>
        {d.can('audit.view') && <div className="card">
          <div className="card-head"><h2>Audit log</h2><span className="small muted">Last 300 actions</span></div>
          <div className="card-body" style={{ maxHeight: 640, overflow: 'auto' }}>
            {!audit ? <span className="muted">Loading…</span> : (
              <table className="static"><tbody>
                {audit.map((a) => {
                  const c = d.all.candidates.find((x) => x.id === a.candidate_id)
                  return (
                    <tr key={a.id}>
                      <td className="small muted nowrap">{fmtDateTime(a.created_at)}</td>
                      <td className="small"><b>{c ? fullName(c) : a.candidate_id ? `#${a.candidate_id}` : 'Account'}</b> · {a.action} — {a.detail}{a.user_name ? <span className="muted"> ({a.user_name})</span> : null}</td>
                    </tr>
                  )
                })}
              </tbody></table>
            )}
          </div>
        </div>}
      </div>
    </>
  )
}
