import { useEffect, useMemo, useState } from 'react'
import { useData } from '../App.jsx'
import { STAGES, SOURCES, fullName, fmtDate, verificationSummary, complianceIssues, autoReview, FIT } from '../lib.js'
import { Icon, StageBadge, Stars, Progress, LevelBadge, go } from '../components/ui.jsx'
import CandidateForm from '../components/CandidateForm.jsx'
import { PoolList, inPool } from '../components/Pool.jsx'

const query = () => new URLSearchParams(window.location.hash.split('?')[1] || '')

export default function Candidates() {
  const d = useData()
  const [q, setQ] = useState(() => query().get('q') || '')
  const [stage, setStage] = useState(() => query().get('stage') || (query().get('q') ? 'all' : 'open'))
  const [source, setSource] = useState('')
  const [sort, setSort] = useState('recent')
  const [adding, setAdding] = useState(() => query().has('new'))
  useEffect(() => { if (query().has('new')) history.replaceState(null, '', '#/candidates') }, [])
  // The header search box can send a new ?q= while this page is already open.
  useEffect(() => {
    const f = () => { const v = query().get('q'); if (v !== null) { setQ(v); setStage('all') } }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return d.candidates
      .filter((c) => !c.purged || stage === 'all')
      .filter((c) => stage === 'all' || (stage === 'open' ? !['hired', 'rejected', 'withdrawn'].includes(c.stage) : c.stage === stage))
      .filter((c) => !source || (source === '__email' ? c.origin === 'email' : c.source === source))
      .filter((c) => !term || [c.first_name, c.last_name, c.email, c.phone, c.id_number, d.vacancyTitle(c.vacancy_id)].join(' ').toLowerCase().includes(term))
      .sort((a, b) => sort === 'score' ? (autoReview(b)?.score ?? -1) - (autoReview(a)?.score ?? -1) : b.updated_at.localeCompare(a.updated_at))
  }, [d, q, stage, source, sort])

  return (
    <>
      <div className="page-head">
        <div><h1>Candidates</h1><p>{stage === 'pool' ? `${d.all.candidates.filter(inPool).length} possible hires · good people to contact first when a job opens` : `${rows.length} shown · every CV with its source, consent and verification status`}</p></div>
        <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />Add candidate</button>
      </div>
      <div className="seg" role="tablist" style={{ marginBottom: 12 }}>
        <button className={stage !== 'pool' && stage !== 'all' ? 'on' : ''} onClick={() => setStage('open')}>In progress</button>
        <button className={stage === 'pool' ? 'on' : ''} onClick={() => setStage('pool')}>Possible hires ({d.all.candidates.filter(inPool).length})</button>
        <button className={stage === 'all' ? 'on' : ''} onClick={() => setStage('all')}>Everyone</button>
      </div>
      {stage === 'pool' ? <PoolList /> : <>
      <div className="filters">
        <input type="search" placeholder="Search name, ID number, phone, role…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="open">In progress</option>
          <option value="all">All stages</option>
          {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>
          <option value="__email">Imported from email</option>
          {SOURCES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="recent">Most recent first</option>
          <option value="score">Best review score first</option>
        </select>
      </div>
      <div className="card table-wrap">
        {rows.length === 0 ? <div className="empty">No candidates match these filters.</div> : (
          <table>
            <thead><tr><th>Candidate</th><th>Store</th><th>Stage</th><th>Source</th><th>First review</th><th>Verified</th><th>Rating</th><th>Updated</th></tr></thead>
            <tbody>
              {rows.map((c) => {
                const v = verificationSummary(c.id, d.checks)
                const issues = complianceIssues(c, d.checks, d.retention, d.all.candidates)
                return (
                  <tr key={c.id} onClick={() => go(`candidates/${c.id}`)}>
                    <td className="name-cell">
                      <b>{fullName(c)}</b><span>{d.vacancyTitle(c.vacancy_id)}</span>
                      {issues[0] && <div style={{ marginTop: 4 }}><LevelBadge level={issues[0].level}>{issues[0].text}</LevelBadge></div>}
                    </td>
                    <td className="nowrap">{d.storeName(c.store_id)}</td>
                    <td><StageBadge stage={c.stage} /></td>
                    <td className="small">{c.source || <span className="muted">—</span>}{c.origin === 'email' && <div><span className="badge" style={{ marginTop: 4 }}>From email</span></div>}</td>
                    <td>{(() => { const rv = autoReview(c); if (!rv) return <span className="small muted">—</span>; const f = FIT[rv.fit] || FIT.unknown
                      return <span className={`score-chip ${f.level}`} title={f.label}>{rv.score ?? '?'}</span> })()}</td>
                    <td><Progress {...v} /></td>
                    <td><Stars value={c.rating} /></td>
                    <td className="small muted nowrap">{fmtDate(c.updated_at)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      </>}
      {adding && <CandidateForm onClose={() => setAdding(false)} onSaved={(c) => { setAdding(false); go(`candidates/${c.id}`) }} />}
    </>
  )
}
