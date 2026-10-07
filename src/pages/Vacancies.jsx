import { useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import Advertise from '../components/Advertise.jsx'
import { inPool } from '../components/Pool.jsx'
import { ACTIVE_STAGES, fmtDate, LICENCES, optLabel } from '../lib.js'
import { Icon, Modal, ConfirmModal, Clamp, useToast, go } from '../components/ui.jsx'

export default function Vacancies() {
  const d = useData()
  const [edit, setEdit] = useState(null)
  const [adv, setAdv] = useState(null)
  const [show, setShow] = useState('open')
  const rows = d.vacancies.filter((v) => show === 'all' || v.status === show).sort((a, b) => b.created_at.localeCompare(a.created_at))
  return (
    <>
      <div className="page-head">
        <div><h1>Vacancies</h1><p>Roles you are hiring for at each store</p></div>
        <button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" />New vacancy</button>
      </div>
      <div className="filters">
        <div className="seg">
          {[['open', 'Open'], ['draft', 'Draft'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) =>
            <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}</button>)}
        </div>
      </div>
      <div className="card table-wrap">
        {rows.length === 0 ? <div className="empty">No vacancies here yet.</div> : (
          <table>
            <thead><tr><th>Role</th><th>Store</th><th>Type</th><th>Candidates</th><th>Hired</th><th>Closes</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((v) => {
                const cs = d.all.candidates.filter((c) => c.vacancy_id === v.id)
                return (
                  <tr key={v.id} onClick={() => setEdit(v)}>
                    <td className="name-cell"><b>{v.title}</b>{v.description && <span><Clamp lines={2}>{v.description}</Clamp></span>}</td>
                    <td>{d.storeName(v.store_id)}</td>
                    <td className="small">{v.employment_type}</td>
                    <td>{cs.filter((c) => ACTIVE_STAGES.includes(c.stage)).length} active <span className="muted small">/ {cs.length}</span></td>
                    <td>{cs.filter((c) => c.stage === 'hired').length}</td>
                    <td className="small nowrap">{fmtDate(v.closing_date)}</td>
                    <td><span className={`badge ${v.status === 'open' ? 'good' : ''}`}>{v.status[0].toUpperCase() + v.status.slice(1)}</span></td>
                    <td className="nowrap">{v.status === 'open' && (() => {
                    const n = d.all.candidates.filter((c) => inPool(c) && (c.store_id === v.store_id || String(c.other_stores || '').split(',').includes(String(v.store_id)))).length
                    return <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      {n > 0 && <a className="badge warning" href="#/candidates?stage=pool" onClick={(e) => e.stopPropagation()} title="Contact these people before advertising">{n} possible hire{n > 1 ? 's' : ''}</a>}
                      <button className="btn sm primary" onClick={(e) => { e.stopPropagation(); setAdv(v) }}>Advertise</button></span>
                  })()}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {edit && <VacancyForm v={edit} onClose={() => setEdit(null)} />}
      {adv && <Advertise v={adv} onClose={() => setAdv(null)} />}
    </>
  )
}

function VacancyForm({ v, onClose }) {
  const d = useData()
  const toast = useToast()
  const [f, setF] = useState({
    store_id: d.store !== 'all' ? Number(d.store) : d.activeStores[0]?.id, title: '', employment_type: 'Full-time', status: 'open', closing_date: '', description: '',
    salary: '', shift_start: '08:30', shift_end: '17:00', weekends: 1, licence_required: '', ...v,
  })
  const [err, setErr] = useState('')
  const [deleting, setDeleting] = useState(false)
  const applicants = v.id ? d.all.candidates.filter((c) => c.vacancy_id === v.id).length : 0
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    try { await api.post('vacancy_save', f); await d.reload(); toast('Vacancy saved'); onClose() } catch (e) { setErr(e.message) }
  }
  const ad = `${f.title} — Cash Converters ${d.storeName(f.store_id)}\n\n${f.description}\n\nType: ${f.employment_type}${f.shift_start && f.shift_end ? `\nHours: ${f.shift_start}–${f.shift_end}${Number(f.weekends) ? ', including weekends' : ''}` : ''}${f.licence_required ? `\nRequires: ${optLabel(LICENCES, f.licence_required)} driver’s licence` : ''}${f.closing_date ? `\nClosing date: ${fmtDate(f.closing_date)}` : ''}\n\nTo apply, bring your CV and a copy of your ID to the store. By applying you consent to Cash Converters ${d.storeName(f.store_id)} processing your personal information for recruitment purposes, including verification of your qualifications and references. Unsuccessful applications are deleted after ${d.retention} months.`
  return (
    <Modal title={v.id ? 'Edit vacancy' : 'New vacancy'} onClose={onClose}
      footer={<>{v.id && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setDeleting(true)}
          title={applicants ? 'Has applicants — set to Closed instead' : ''}><Icon name="trash" />Delete</button>}
        <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <label className="field full">Job title<input value={f.title} onChange={set('title')} placeholder="e.g. Sales Assistant" /></label>
        <label className="field">Store
          <select value={f.store_id} disabled={d.activeStores.length < 2} onChange={(e) => setF({ ...f, store_id: Number(e.target.value) })}>
            {d.activeStores.map((s) => <option key={s.id} value={s.id}>{s.name.replace('Cash Converters ', '')}</option>)}
          </select>
        </label>
        <label className="field">Type
          <select value={f.employment_type} onChange={set('employment_type')}>{['Full-time', 'Part-time', 'Temporary', 'Learnership / Internship'].map((t) => <option key={t}>{t}</option>)}</select>
        </label>
        <label className="field">Status
          <select value={f.status} onChange={set('status')}><option value="open">Open</option><option value="draft">Draft</option><option value="closed">Closed</option></select>
        </label>
        <label className="field">Closing date<input type="date" value={f.closing_date || ''} onChange={set('closing_date')} /></label>
        <label className="field">Monthly pay (R) <span className="hint">Used to check if a candidate’s transport cost is affordable</span>
          <input type="number" min="0" inputMode="numeric" value={f.salary ?? ''} onChange={set('salary')} />
        </label>
        <label className="field">Licence required
          <select value={f.licence_required || ''} onChange={set('licence_required')}>
            <option value="">Not required</option>
            {LICENCES.filter((l) => !['', 'none', 'learner'].includes(l.key)).map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
        </label>
        <label className="field">Shift starts<input type="time" value={f.shift_start || ''} onChange={set('shift_start')} /></label>
        <label className="field">Shift ends <span className="hint">After 18:00 flags candidates who rely on taxis or buses</span>
          <input type="time" value={f.shift_end || ''} onChange={set('shift_end')} />
        </label>
        <label className="check-line full"><input type="checkbox" checked={!!Number(f.weekends)} onChange={(e) => setF({ ...f, weekends: e.target.checked ? 1 : 0 })} />Includes weekend shifts</label>
        <label className="field full">Description & requirements<textarea value={f.description || ''} onChange={set('description')} rows={4} /></label>
      </div>
      {f.title && (
        <div className="stack" style={{ gap: 8 }}>
          <div className="spread"><h3>Ready-to-post advert</h3>
            <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(ad); toast('Advert copied') }}><Icon name="copy" />Copy</button></div>
          <pre className="small" style={{ whiteSpace: 'pre-wrap', background: 'var(--muted-2)', padding: 12, borderRadius: 8, margin: 0, fontFamily: 'inherit' }}>{ad}</pre>
          <span className="small muted">Includes the POPIA notice, so consent starts from the moment someone applies. Paste it on Facebook, WhatsApp or job boards.</span>
        </div>
      )}
      {err && <div className="error">{err}</div>}
      {deleting && (
        <ConfirmModal title="Delete vacancy" confirmLabel="Delete vacancy" onClose={() => setDeleting(false)}
          onConfirm={async () => { await api.post('vacancy_delete', { id: v.id }); await d.reload(); toast('Vacancy deleted'); onClose() }}>
          {applicants
            ? <div className="alert warning"><Icon name="alert" /><span className="grow">{applicants} candidate(s) applied for this role, so it can’t be deleted. Set its status to <b>Closed</b> instead. That keeps their history intact.</span></div>
            : <p style={{ margin: 0 }}>Delete <b>{v.title}</b> at {d.storeName(v.store_id)}? Nobody has applied for it yet.</p>}
        </ConfirmModal>
      )}
    </Modal>
  )
}
