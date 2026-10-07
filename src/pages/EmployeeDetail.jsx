import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import {
  REVIEW_CRITERIA, REVIEW_TYPES, EMP_STATUS, optLabel, employeeName, reviewDue, fmtDate, scoreLabel, transportLabel, addMonths,
} from '../lib.js'
import { Icon, Modal, ConfirmModal, LevelBadge, useToast, go } from '../components/ui.jsx'
import { EmployeeForm } from './Employees.jsx'
import PayDetails from '../components/PayDetails.jsx'

export default function EmployeeDetail({ id }) {
  const d = useData()
  const toast = useToast()
  const [rec, setRec] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [reviewing, setReviewing] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [delReview, setDelReview] = useState(null)
  const load = useCallback(() => api.get('employee', { id }).then(setRec).catch((e) => setError(e.message)), [id])
  useEffect(() => { load() }, [load])
  const refresh = async () => { await Promise.all([load(), d.reload()]) }

  if (error) return <div className="card card-pad"><p className="error">{error}</p><a href="#/employees">Back to employees</a></div>
  if (!rec) return <div className="muted">Loading…</div>
  const e = rec.employee
  const due = reviewDue(e, rec.reviews, d.settings.review_cycle_months || 6)
  const trend = [...rec.reviews].filter((r) => r.overall != null).reverse()

  return (
    <>
      <a href="#/employees" className="small row" style={{ gap: 4, marginBottom: 10 }}><Icon name="back" width="14" height="14" />Employees</a>
      <div className="page-head">
        <div>
          <div className="row"><h1>{employeeName(e)}</h1><span className={`badge ${e.status === 'active' ? 'good' : e.status === 'probation' ? 'warning' : ''}`}>{optLabel(EMP_STATUS, e.status)}</span></div>
          <p>{e.position || 'No position'} · {d.storeName(e.store_id)}{e.start_date ? ` · since ${fmtDate(e.start_date)}` : ''}</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setEditing(true)}>Edit details</button>
          {e.status !== 'left' && <button className="btn primary" onClick={() => setReviewing({})}><Icon name="plus" />New review</button>}
        </div>
      </div>

      {due && (due.overdue || due.soon) && (
        <div className={`alert ${due.overdue ? 'critical' : 'warning'}`} style={{ marginBottom: 16 }}>
          <Icon name="alert" /><span className="grow">{e.status === 'probation' ? 'Probation review' : 'Review'} {due.overdue ? `overdue by ${Math.abs(due.days)} days` : `due in ${due.days} days`} ({fmtDate(due.due.toISOString())}).</span>
          <button className="btn sm" onClick={() => setReviewing({ review_type: e.status === 'probation' ? 'probation' : 'regular' })}>Start review</button>
        </div>
      )}

      <div className="detail-grid">
        <div className="stack">
          <div className="card">
            <div className="card-head"><h2>Reviews</h2><span className="small muted">{rec.reviews.length} on record</span></div>
            <div className="card-body stack" style={{ gap: 12 }}>
              {trend.length > 1 && (
                <div className="trend" aria-label="Overall score over time">
                  {trend.map((r) => (
                    <div key={r.id} className="trend-col" title={`${fmtDate(r.review_date)}: ${r.overall}/5`}>
                      <span className="col-val">{r.overall}</span>
                      <span className="col-bar" style={{ height: `${(Number(r.overall) / 5) * 100}%` }} />
                      <span className="col-label">{new Date(r.review_date).toLocaleDateString('en-ZA', { month: 'short', year: '2-digit' })}</span>
                    </div>
                  ))}
                </div>
              )}
              {rec.reviews.length === 0 && <div className="empty small">No reviews yet. {e.status === 'probation' ? 'The probation review is due 3 months after the start date.' : ''}</div>}
              {rec.reviews.map((r) => (
                <div key={r.id} className="review-item">
                  <div className="spread">
                    <div><b>{optLabel(REVIEW_TYPES, r.review_type)}</b> · {fmtDate(r.review_date)}
                      <div className="small muted">{r.reviewer_name || '—'}{r.source === 'excel' ? ' · imported from Excel' : ''}</div></div>
                    <div className="row" style={{ gap: 8 }}>
                      {r.overall != null && <span className="score-pill">{r.overall}<small>/5</small></span>}
                      <span className="small muted">{scoreLabel(r.overall)}</span>
                    </div>
                  </div>
                  {Object.keys(r.scores || {}).length > 0 && (
                    <div className="score-grid">
                      {REVIEW_CRITERIA.filter((c) => r.scores[c.key]).map((c) => (
                        <div key={c.key}><span className="small">{c.label}</span><span className="dots">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= r.scores[c.key] ? 'on' : ''} />)}</span></div>
                      ))}
                    </div>
                  )}
                  {r.strengths && <p className="small" style={{ margin: 0 }}><b>Doing well:</b> {r.strengths}</p>}
                  {r.improve && <p className="small" style={{ margin: 0 }}><b>To improve:</b> {r.improve}</p>}
                  {r.goals && <p className="small" style={{ margin: 0 }}><b>Goals:</b> {r.goals}</p>}
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn sm ghost" onClick={() => setReviewing(r)}>Edit</button>
                    {d.can('employees.delete') && <button className="btn sm ghost danger" onClick={() => setDelReview(r)}>Delete</button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <div className="card-head"><h2>Details</h2></div>
            <div className="card-body">
              <dl className="kv">
                <dt>Employee no</dt><dd>{e.employee_no || '—'}</dd>
                <dt>Store</dt><dd>{d.storeName(e.store_id)}</dd>
                <dt>Position</dt><dd>{e.position || '—'}</dd>
                <dt>Started</dt><dd>{fmtDate(e.start_date)}</dd>
                {e.end_date && <><dt>Left</dt><dd>{fmtDate(e.end_date)}</dd></>}
                <dt>ID number</dt><dd className="mono">{e.id_number || '—'}</dd>
                <dt>Cellphone</dt><dd>{e.phone ? <a href={`tel:${e.phone.replace(/\s/g, '')}`}>{e.phone}</a> : '—'}</dd>
                <dt>Email</dt><dd>{e.email ? <a href={`mailto:${e.email}`}>{e.email}</a> : '—'}</dd>
                <dt>Travel</dt><dd>{e.transport ? transportLabel(e.transport) : '—'}{e.home_area ? ` from ${e.home_area}` : ''}</dd>
                <dt>Next review</dt><dd>{due ? fmtDate(due.due.toISOString()) : '—'}</dd>
                <dt>Record from</dt><dd>{e.source === 'hired' ? 'Hired through the dashboard' : e.source === 'excel' ? 'Excel import' : 'Added by hand'}</dd>
              </dl>
              {e.candidate_id && <a className="btn sm" style={{ marginTop: 12 }} href={`#/candidates/${e.candidate_id}`}>Open recruitment record</a>}
              {e.notes && <p className="small" style={{ whiteSpace: 'pre-wrap', margin: '12px 0 0' }}>{e.notes}</p>}
            </div>
          </div>
          {d.can('pay.view') && <PayDetails e={e} onSaved={refresh} />}
          {d.can('employees.delete') && (
            <div className="card">
              <div className="card-head"><h2>Record</h2></div>
              <div className="card-body stack" style={{ gap: 8 }}>
                <p className="small muted" style={{ margin: 0 }}>When someone leaves, set status to <b>Left</b> with an end date. That keeps their history. Delete only removes records added by mistake.</p>
                <button className="btn ghost danger sm" style={{ justifySelf: 'start' }} onClick={() => setDeleting(true)}><Icon name="trash" />Delete employee record</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {editing && <EmployeeForm employee={e} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); refresh(); toast('Saved') }} />}
      {reviewing && <ReviewForm e={e} review={reviewing} onClose={() => setReviewing(null)} onSaved={() => { setReviewing(null); refresh(); toast('Review saved') }} />}
      {deleting && (
        <ConfirmModal title={`Delete ${employeeName(e)}`} confirmLabel="Delete" typeToConfirm="DELETE" needPassword onClose={() => setDeleting(false)}
          onConfirm={async (pw) => { await api.post('employee_delete', { id: e.id, confirm_password: pw }); await d.reload(); toast('Employee deleted'); go('employees') }}>
          <p style={{ margin: 0 }}>This deletes the employee record and all {rec.reviews.length} review(s).</p>
        </ConfirmModal>
      )}
      {delReview && (
        <ConfirmModal title="Delete review" confirmLabel="Delete review" needPassword onClose={() => setDelReview(null)}
          onConfirm={async (pw) => { await api.post('review_delete', { id: delReview.id, confirm_password: pw }); setDelReview(null); refresh(); toast('Review deleted') }}>
          <p style={{ margin: 0 }}>Delete the {fmtDate(delReview.review_date)} review?</p>
        </ConfirmModal>
      )}
    </>
  )
}

function ReviewForm({ e, review, onClose, onSaved }) {
  const d = useData()
  const today = new Date().toISOString().slice(0, 10)
  const cycle = d.settings.review_cycle_months || 6
  const [f, setF] = useState(() => ({
    review_date: today, review_type: 'regular', scores: {}, strengths: '', improve: '', goals: '',
    next_review: addMonths(today, cycle).toISOString().slice(0, 10), end_probation: false, ...review,
  }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const scored = Object.values(f.scores || {}).filter(Boolean)
  const avg = scored.length ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10 : null
  const save = async () => {
    setErr('')
    if (!scored.length) return setErr('Score at least one area')
    setBusy(true)
    try { await api.post('review_save', { ...f, employee_id: e.id }); onSaved() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={`${review.id ? 'Edit' : 'New'} review: ${employeeName(e)}`} onClose={onClose}
      footer={<><span className="small muted" style={{ marginRight: 'auto' }}>Overall: <b>{avg ?? '—'}</b>/5 · {scoreLabel(avg)}</span>
        <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save review</button></>}>
      <div className="form-grid">
        <label className="field">Review date<input type="date" value={f.review_date} onChange={(x) => setF({ ...f, review_date: x.target.value })} /></label>
        <label className="field">Type<select value={f.review_type} onChange={(x) => setF({ ...f, review_type: x.target.value })}>{REVIEW_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
      </div>
      <div className="stack" style={{ gap: 10 }}>
        <span className="small muted">Score each area: 1 = needs a lot of support, 3 = meets expectations, 5 = excellent. Leave out areas that don’t apply to the role.</span>
        {REVIEW_CRITERIA.map((c) => (
          <div key={c.key} className="spread">
            <span>{c.label}</span>
            <div className="seg">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className={f.scores?.[c.key] === n ? 'on' : ''} aria-label={`${c.label}: ${n}`}
                  onClick={() => setF({ ...f, scores: { ...f.scores, [c.key]: f.scores?.[c.key] === n ? undefined : n } })}>{n}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <label className="field">What they do well<textarea value={f.strengths} onChange={(x) => setF({ ...f, strengths: x.target.value })} /></label>
      <label className="field">What to improve<textarea value={f.improve} onChange={(x) => setF({ ...f, improve: x.target.value })} /></label>
      <label className="field">Goals until the next review<textarea value={f.goals} onChange={(x) => setF({ ...f, goals: x.target.value })} /></label>
      <div className="form-grid">
        <label className="field">Next review<input type="date" value={f.next_review || ''} onChange={(x) => setF({ ...f, next_review: x.target.value })} /></label>
        {e.status === 'probation' && <label className="check-line" style={{ alignSelf: 'end' }}><input type="checkbox" checked={!!f.end_probation} onChange={(x) => setF({ ...f, end_probation: x.target.checked })} />Passed probation, mark as Active</label>}
      </div>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}
