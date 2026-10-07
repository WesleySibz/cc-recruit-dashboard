import { useCallback, useEffect, useRef, useState } from 'react'
import { api, isDemo } from '../api.js'
import { useData } from '../App.jsx'
import {
  STAGES, CHECKS, CHECK_STATUSES, DOC_KINDS, CLOSED_STAGES, docKindLabel, parseSaId, findDuplicates, fullName,
  fmtDate, fmtDateTime, fmtSize, complianceIssues, verificationSummary, addMonths,
  logisticsFlags, transportLabel, optLabel, LICENCES, AVAILABILITY, LATE_OK, autoReview, FIT,
} from '../lib.js'
import { Icon, StageBadge, Stars, LevelBadge, Progress, Modal, ConfirmModal, HelpTip, Clamp, useToast, go } from '../components/ui.jsx'
import CandidateForm from '../components/CandidateForm.jsx'
import { PoolCard } from '../components/Pool.jsx'

export default function CandidateDetail({ id }) {
  const d = useData()
  const toast = useToast()
  const [rec, setRec] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [stageTo, setStageTo] = useState(null)
  const [purging, setPurging] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(() => api.get('candidate', { id }).then(setRec).catch((e) => setError(e.message)), [id])
  useEffect(() => { load() }, [load])
  const refresh = async () => { await Promise.all([load(), d.reload()]) }

  if (error) return <div className="card card-pad"><p className="error">{error}</p><a href="#/candidates">Back to candidates</a></div>
  if (!rec) return <div className="muted">Loading…</div>
  const c = rec.candidate
  const allChecks = d.all.checks
  const issues = complianceIssues(c, allChecks, d.retention, d.all.candidates)
  const v = verificationSummary(c.id, allChecks)
  const idInfo = c.id_type === 'sa_id' ? parseSaId(c.id_number) : null
  const dups = c.purged ? [] : findDuplicates(c, d.all.candidates)

  const doExport = async () => {
    if (!isDemo()) { window.location.href = api.exportUrl(c.id); return }
    const data = await api.get('export', { id: c.id })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    a.download = `candidate-${c.id}-export.json`; a.click()
  }

  return (
    <>
      <a href="#/candidates" className="small row" style={{ gap: 4, marginBottom: 10 }}><Icon name="back" width="14" height="14" />Candidates</a>
      <div className="page-head">
        <div>
          <div className="row"><h1>{fullName(c)}</h1><StageBadge stage={c.stage} /></div>
          <p>{d.vacancyTitle(c.vacancy_id)} · {d.storeName(c.store_id)} · added {fmtDate(c.created_at)}</p>
        </div>
        {!c.purged && <div className="row">
          <button className="btn" onClick={() => setEditing(true)}>Edit details</button>
        </div>}
      </div>

      {!c.purged && d.can('candidates.decide') && (
        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="spread" style={{ marginBottom: 10 }}><h3>Move to stage</h3><span className="small muted">Every change is logged with date and time</span></div>
          <div className="seg">
            {STAGES.map((s) => (
              <button key={s.key} className={c.stage === s.key ? 'on' : ''} onClick={() => s.key !== c.stage && setStageTo(s.key)}>{s.label}</button>
            ))}
          </div>
        </div>
      )}

      <div className="detail-grid">
        <div className="stack">
          {!c.purged && d.can('candidates.decide') && <Checklist c={c} checks={rec.checks} v={v} onChange={refresh} />}
          {!c.purged && <Documents c={c} docs={rec.documents} onChange={refresh} toast={toast} />}
          <Timeline c={c} activity={rec.activity} onChange={refresh} />
        </div>

        <div className="stack">
          {!c.purged && autoReview(c) && <AutoReviewCard c={c} onChanged={refresh} onRemoved={async () => { await d.reload(); go('candidates') }} />}
          {issues.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              {issues.map((i, n) => <div key={n} className={`alert ${i.level}`}><Icon name="alert" /><span className="grow">{i.text}</span></div>)}
            </div>
          )}
          <div className="card">
            <div className="card-head"><h2>Profile</h2><Stars value={c.rating} /></div>
            <div className="card-body">
              <dl className="kv">
                <dt>Email</dt><dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : '—'}</dd>
                <dt>Cellphone</dt><dd>{c.phone ? <a href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a> : '—'}</dd>
                <dt>{c.id_type === 'sa_id' ? 'SA ID' : 'Passport'}</dt><dd className="mono">{c.id_number || '—'}</dd>
                {idInfo && <><dt>ID check</dt><dd>{idInfo.valid
                  ? <LevelBadge level="good">Valid · {idInfo.dob} · age {idInfo.age}</LevelBadge>
                  : <LevelBadge level="critical">{idInfo.reason}</LevelBadge>}</dd></>}
                {idInfo?.valid && <><dt>From ID</dt><dd>{idInfo.citizenship}</dd></>}
                <dt>Nationality</dt><dd>{c.nationality || '—'}</dd>
                <dt>Verified</dt><dd><Progress {...v} /></dd>
              </dl>
              {c.summary && <p style={{ margin: '14px 0 0', whiteSpace: 'pre-wrap' }} className="small"><Clamp lines={4}>{c.summary}</Clamp></p>}
            </div>
          </div>

          {!c.purged && <PoolCard c={c} onChanged={refresh} />}
          {!c.purged && <TravelCard c={c} vacancy={d.all.vacancies.find((x) => x.id === c.vacancy_id)} storeName={d.storeName} onEdit={() => setEditing(true)} />}

          {dups.length > 0 && (
            <div className="card">
              <div className="card-head"><h2>Possible duplicates</h2></div>
              <div className="card-body stack" style={{ gap: 8 }}>
                {dups.map((o) => (
                  <a key={o.id} href={`#/candidates/${o.id}`} className="alert serious" style={{ color: 'inherit', textDecoration: 'none' }}>
                    <Icon name="copy" /><span className="grow"><b>{fullName(o)}</b> — same {o._matchOn.join(' & ')}<br />
                      <span className="small muted">{d.storeName(o.store_id)} · {STAGES.find((s) => s.key === o.stage)?.label} · {fmtDate(o.created_at)}</span></span>
                  </a>
                ))}
                <p className="small muted" style={{ margin: 0 }}>Same ID number under a different name can mean identity fraud — confirm the original ID in person.</p>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-head"><h2>Source & consent</h2></div>
            <div className="card-body">
              <dl className="kv">
                <dt>Source</dt><dd>{c.source || '—'}</dd>
                {c.source_detail && <><dt>Details</dt><dd>{c.source_detail}</dd></>}
                <dt>POPIA consent</dt><dd>{Number(c.consent_given) ? <LevelBadge level="good">Given</LevelBadge> : <LevelBadge level="critical">Not recorded</LevelBadge>}</dd>
                <dt>Method</dt><dd>{c.consent_method || '—'}</dd>
                <dt>Date</dt><dd>{fmtDate(c.consent_date)}</dd>
                {CLOSED_STAGES.includes(c.stage) && <><dt>Delete by</dt><dd>{fmtDate(addMonths(c.updated_at, d.retention).toISOString())}</dd></>}
              </dl>
            </div>
          </div>

          {d.can('candidates.delete') && <div className="card">
            <div className="card-head"><h2>Candidate’s rights</h2></div>
            <div className="card-body stack" style={{ gap: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>Under POPIA a candidate may ask what you hold on them, or ask you to delete it.</p>
              <button className="btn" onClick={doExport}><Icon name="download" />Export everything we hold (JSON)</button>
              {!c.purged && (
                <button className="btn danger" onClick={() => setPurging(true)} disabled={!CLOSED_STAGES.includes(c.stage)}
                  title={CLOSED_STAGES.includes(c.stage) ? '' : 'Set to Not successful or Withdrawn first'}>
                  <Icon name="trash" />Purge personal information
                </button>
              )}
              <button className="btn ghost danger sm" style={{ justifySelf: 'start' }} onClick={() => setDeleting(true)}>
                <Icon name="trash" />Delete record entered by mistake
              </button>
            </div>
          </div>}
        </div>
      </div>

      {editing && <CandidateForm candidate={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); refresh(); toast('Saved') }} />}
      {stageTo && <StageModal c={c} to={stageTo} v={v} onClose={() => setStageTo(null)} onDone={() => {
        const from = c.stage, to = stageTo
        setStageTo(null); refresh()
        toast(`Moved to ${STAGES.find((s) => s.key === to)?.label}`, to === 'hired' ? undefined : {
          action: { label: 'Undo', onClick: async () => { await api.post('stage', { id: c.id, stage: from, note: 'Undone' }); refresh() } },
        })
      }} />}
      {purging && (
        <ConfirmModal title="Purge personal information" confirmLabel="Delete permanently" typeToConfirm="DELETE" needPassword
          onClose={() => setPurging(false)}
          onConfirm={async (pw) => { await api.post('purge', { id: c.id, confirm_password: pw }); setPurging(false); refresh(); toast('Personal information deleted') }}>
          <p style={{ margin: 0 }}>This permanently deletes <b>{fullName(c)}</b>’s name, contact details, ID number, notes and every uploaded document.
            An anonymous record (store, role, source, stage) stays for your recruitment statistics.</p>
        </ConfirmModal>
      )}
      {deleting && (
        <ConfirmModal title="Delete this record completely" confirmLabel="Delete record" typeToConfirm="DELETE" needPassword
          onClose={() => setDeleting(false)}
          onConfirm={async (pw) => { await api.post('candidate_delete', { id: c.id, confirm_password: pw }); await d.reload(); toast('Record deleted'); go('candidates') }}>
          <p style={{ margin: 0 }}>Use this only for a record added by mistake, such as a duplicate or test entry. Everything about <b>{fullName(c)}</b> is removed,
            including documents, checks and history. Only a one-line note that record #{c.id} was deleted stays in the audit log.</p>
          <p className="small muted" style={{ margin: 0 }}>For a real candidate who didn’t get the job, use <b>Purge</b> after the retention period instead.</p>
        </ConfirmModal>
      )}
    </>
  )
}

const REJECT_REASONS = [
  'Does not meet the minimum requirements', 'Less experience than other candidates', 'Failed a verification check',
  'Did not attend the interview', 'Not available for the required hours', 'Role filled by another candidate',
]

function StageModal({ c, to, v, onClose, onDone }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const needsReason = to === 'rejected'
  const label = STAGES.find((s) => s.key === to).label
  const risky = ['offer', 'hired'].includes(to) && (v.failed || v.done < v.total)
  const save = async () => {
    setBusy(true); setErr('')
    try { await api.post('stage', { id: c.id, stage: to, note }); onDone() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={`Move to “${label}”`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy || (needsReason && !note.trim())}>Confirm</button></>}>
      {risky && <div className={`alert ${v.failed ? 'critical' : 'warning'}`}><Icon name="alert" /><span className="grow">
        {v.failed ? 'A verification check found a problem.' : `Only ${v.done} of ${v.total} verification checks are complete.`} Make sure you are comfortable before making an offer.</span></div>}
      {to === 'rejected' && <div className="alert warning"><Icon name="info" /><span className="grow">
        Record a fair, job-related reason. Decisions may not be based on race, gender, religion, disability, pregnancy or other grounds listed in the Employment Equity Act s6.</span></div>}
      {needsReason && (
        <div className="row" style={{ gap: 6 }}>
          {REJECT_REASONS.map((x) => <button key={x} type="button" className="btn sm" onClick={() => setNote(x)}>{x}</button>)}
        </div>
      )}
      <label className="field">Reason / note {needsReason ? '(required)' : '(optional)'}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}

function Checklist({ c, checks, v, onChange }) {
  const map = Object.fromEntries(checks.map((x) => [x.check_key, x]))
  return (
    <div className="card">
      <div className="card-head"><div><h2>Verification checklist<HelpTip topic="checklist" /></h2><p className="small muted" style={{ margin: '2px 0 0' }}>Confirm the CV is true before an offer</p></div><Progress {...v} /></div>
      <div className="card-body stack" style={{ gap: 10 }}>
        {CHECKS.map((def) => <CheckItem key={def.key} c={c} def={def} rec={map[def.key]} onChange={onChange} />)}
      </div>
    </div>
  )
}

function CheckItem({ c, def, rec, onChange }) {
  const status = rec?.status || 'pending'
  const [notes, setNotes] = useState(rec?.notes || '')
  const [open, setOpen] = useState(false)
  useEffect(() => setNotes(rec?.notes || ''), [rec?.notes])
  const save = async (s) => { await api.post('check', { candidate_id: c.id, check_key: def.key, status: s, notes }); onChange() }
  return (
    <div className={`check-item ${status}`}>
      <div className="spread">
        <div><b>{def.label}</b><div className="small muted">{def.help}</div></div>
        <div className="seg">
          {CHECK_STATUSES.map((s) => <button key={s.key} className={status === s.key ? 'on' : ''} onClick={() => save(s.key)}>{s.label}</button>)}
        </div>
      </div>
      <div className="check-law">Law: {def.law}</div>
      {rec?.checked_at && <div className="small muted">Last updated {fmtDateTime(rec.checked_at)}{rec.notes ? ` — ${rec.notes}` : ''}</div>}
      {open ? (
        <div className="row">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Who did you speak to? What did they confirm?" style={{ flex: 1 }} />
          <button className="btn sm primary" onClick={async () => { await save(status); setOpen(false) }}>Save note</button>
        </div>
      ) : <button className="btn sm ghost" style={{ justifySelf: 'start', paddingLeft: 0, color: 'var(--primary)' }} onClick={() => setOpen(true)}>Add note</button>}
    </div>
  )
}

function Documents({ c, docs, onChange, toast }) {
  const [kind, setKind] = useState('cv')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const input = useRef()
  const upload = async (e) => {
    const file = e.target.files[0]; if (!file) return
    setErr('')
    if (file.size > 8 * 1024 * 1024) { setErr('File is larger than 8 MB'); return }
    setBusy(true)
    try { await api.upload(c.id, kind, file); toast('Uploaded'); onChange() } catch (x) { setErr(x.message) } finally { setBusy(false); input.current.value = '' }
  }
  // Delete waits 7 seconds so “Undo” can bring the file back; no blocking “Are you sure?” box.
  const [hidden, setHidden] = useState([])
  const del = (doc) => {
    let undone = false
    setHidden((h) => [...h, doc.id])
    toast(`${doc.original_name} deleted`, { action: { label: 'Undo', onClick: () => { undone = true; setHidden((h) => h.filter((x) => x !== doc.id)) } } })
    setTimeout(async () => { if (!undone) { await api.post('doc_delete', { id: doc.id }); onChange() } }, 7200)
  }
  return (
    <div className="card">
      <div className="card-head"><h2>Documents</h2><span className="small muted">{docs.length} file{docs.length === 1 ? '' : 's'}</span></div>
      <div className="card-body">
        {docs.filter((doc) => !hidden.includes(doc.id)).map((doc) => (
          <div className="doc" key={doc.id}>
            <div className="doc-icon">{(doc.original_name.split('.').pop() || '').toUpperCase().slice(0, 4)}</div>
            <div className="grow">
              <b title={doc.original_name}>{doc.original_name}</b>
              <span className="small muted">{docKindLabel(doc.kind)} · {fmtSize(doc.size)} · {fmtDateTime(doc.uploaded_at)}</span>
              <div className="mono muted" style={{ fontSize: '.7rem' }} title="SHA-256 fingerprint — proves the file has not been changed since upload">#{doc.sha256?.slice(0, 16)}</div>
            </div>
            {doc.archived_at
              ? <span className="badge" title="Removed from the server after being saved to the owner's laptop">Archived {fmtDate(doc.archived_at)}</span>
              : <a className="btn sm" href={api.docUrl(doc)} target="_blank" rel="noopener">Open</a>}
            <button className="btn sm ghost danger" onClick={() => del(doc)} aria-label="Delete"><Icon name="trash" /></button>
          </div>
        ))}
        <div className="dropzone" style={{ marginTop: docs.length ? 12 : 0 }}>
          <div className="row">
            <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto', flex: 1 }}>
              {DOC_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
            </select>
            <button className="btn primary" onClick={() => input.current.click()} disabled={busy}><Icon name="plus" />{busy ? 'Uploading…' : 'Upload file'}</button>
            <input ref={input} type="file" hidden accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" onChange={upload} />
          </div>
          <span className="small muted">PDF, Word or photo, up to 8 MB. Files are private — only you can open them when signed in.</span>
          {err && <span className="error">{err}</span>}
        </div>
      </div>
    </div>
  )
}

const ACTION_LABEL = { created: 'Added', updated: 'Edited', stage: 'Stage', check: 'Check', note: 'Note', upload: 'Upload', doc_delete: 'File deleted', purge: 'Purged', export: 'Exported', view: 'Viewed' }

function Timeline({ c, activity, onChange }) {
  const [text, setText] = useState('')
  const add = async () => { if (!text.trim()) return; await api.post('note', { candidate_id: c.id, text }); setText(''); onChange() }
  return (
    <div className="card">
      <div className="card-head"><h2>Notes & history</h2></div>
      <div className="card-body">
        {!c.purged && (
          <div className="row" style={{ marginBottom: 16 }}>
            <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Add an interview note, call outcome…" style={{ flex: 1 }} />
            <button className="btn" onClick={add}>Add</button>
          </div>
        )}
        <div className="timeline">
          {activity.map((a) => (
            <div className="tl-item" key={a.id}>
              <span className="tl-dot" />
              <div><p><b>{ACTION_LABEL[a.action] || a.action}</b> — {a.detail}</p><time>{fmtDateTime(a.created_at)}{a.user_name ? ` · ${a.user_name}` : ''}</time></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function TravelCard({ c, vacancy, storeName, onEdit }) {
  const flags = logisticsFlags(c, vacancy)
  const others = String(c.other_stores || '').split(',').filter(Boolean).map((id) => storeName(id))
  return (
    <div className="card">
      <div className="card-head"><h2>Location &amp; travel<HelpTip topic="travel" /></h2><button className="btn sm ghost" onClick={onEdit}>Edit</button></div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <dl className="kv">
          <dt>Home area</dt><dd>{c.home_area || '—'}</dd>
          <dt>Gets to work by</dt><dd>{c.transport ? transportLabel(c.transport) : '—'}</dd>
          <dt>Travel time</dt><dd>{c.commute_minutes ? `${c.commute_minutes} min each way` : '—'}</dd>
          <dt>Transport cost</dt><dd>{c.transport_cost ? `R${Number(c.transport_cost).toLocaleString('en-ZA')} / month` : '—'}</dd>
          <dt>Early / late shifts</dt><dd>{optLabel(LATE_OK, c.late_shift_ok || '')}</dd>
          <dt>Availability</dt><dd>{optLabel(AVAILABILITY, c.availability || '')}</dd>
          <dt>Licence</dt><dd>{optLabel(LICENCES, c.licence || '')}</dd>
          {others.length > 0 && <><dt>Would also work at</dt><dd>{others.join(', ')}</dd></>}
          {vacancy?.shift_start && <><dt>Role hours</dt><dd>{vacancy.shift_start}–{vacancy.shift_end}{Number(vacancy.weekends) ? ' + weekends' : ''}</dd></>}
        </dl>
        {flags.length > 0 ? (
          <div className="stack" style={{ gap: 6 }}>
            {flags.map((f, i) => <div key={i} className={`alert ${f.level}`}><Icon name="alert" /><span className="grow">{f.text}</span></div>)}
            <p className="small muted" style={{ margin: 0 }}>Talk these through. Many can be solved with a different store, a lift club or adjusted hours.
              Not having a car is not a fair reason to turn someone down unless the job needs one.</p>
          </div>
        ) : <div className="alert good"><Icon name="check" /><span className="grow">No travel concerns for this role.</span></div>}
      </div>
    </div>
  )
}

function AutoReviewCard({ c, onChanged, onRemoved }) {
  const d = useData()
  const toast = useToast()
  const rv = autoReview(c)
  const [busy, setBusy] = useState(false)
  const [notCv, setNotCv] = useState(false)
  const fit = FIT[rv.fit] || FIT.unknown
  const rerun = async () => {
    setBusy(true)
    try { await api.post('rereview', { id: c.id }); await onChanged(); toast('Review updated') } catch (e) { toast(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="card auto-review">
      <div className="card-head">
        <div><h2>Automatic first review<HelpTip topic="autoreview" /></h2><p className="small muted" style={{ margin: '2px 0 0' }}>Rule-based sorting aid. You make the decision.</p></div>
        {rv.score != null ? <span className={`score-ring ${fit.level}`}>{rv.score}</span> : <span className="score-ring warning">?</span>}
      </div>
      <div className="card-body stack" style={{ gap: 10 }}>
        <LevelBadge level={fit.level}>{fit.label}</LevelBadge>
        {rv.matched?.length > 0 && <div><div className="small muted">Found in the CV</div><ul className="tick-list">{rv.matched.map((m, i) => <li key={i}>{m}</li>)}</ul></div>}
        {rv.missing?.length > 0 && <div><div className="small muted">Not found</div><ul className="cross-list">{rv.missing.map((m, i) => <li key={i}>{m}</li>)}</ul></div>}
        {rv.flags?.map((f, i) => <div key={i} className={`alert ${f.level}`}><Icon name="alert" /><span className="grow">{f.text}</span></div>)}
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" disabled={busy} onClick={rerun}>{busy ? 'Checking…' : 'Re-run review'}</button>
          {c.origin === 'email' && d.can('inbox.manage') && <button className="btn sm ghost danger" onClick={() => setNotCv(true)}>Not a CV</button>}
        </div>
        <span className="small muted">Reviewed {fmtDateTime(rv.reviewed_at)}{c.origin === 'email' ? ' · imported from email' : ''}</span>
      </div>
      {notCv && (
        <ConfirmModal title="Not a job application?" confirmLabel="Remove and return email" onClose={() => setNotCv(false)}
          onConfirm={async () => { const r = await api.post('not_a_cv', { id: c.id }); toast(r.message || 'Removed'); setNotCv(false); onRemoved() }}>
          <p style={{ margin: 0 }}>This deletes the candidate record and attachments here, and moves the original email back into the mailbox inbox so nothing is lost. It won’t be imported again.</p>
        </ConfirmModal>
      )}
    </div>
  )
}
