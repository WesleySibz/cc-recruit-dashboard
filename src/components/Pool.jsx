import { useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import { fullName, fmtDate, addMonths, isoDate, stageLabel, autoReview, FIT } from '../lib.js'
import { Icon, Modal, LevelBadge, useToast, go } from './ui.jsx'

// “Possible hires” (talent pool): good people to contact first when a job opens.
// Keeping a CV for future jobs needs the person's OK (POPIA), so that is recorded with an end date.

export const inPool = (c) => !c.purged && Number(c.possible_hire) === 1
export const poolExpired = (c) => inPool(c) && c.pool_until && c.pool_until < isoDate(new Date())

/** Fields used inside the Add/Edit candidate form. */
export function PoolFields({ f, setF }) {
  const on = !!Number(f.possible_hire)
  return (
    <div className={`full pool-box ${on ? 'on' : ''}`}>
      <label className="check-line"><input type="checkbox" checked={on} onChange={(e) => setF({ ...f, possible_hire: e.target.checked ? 1 : 0, pool_until: f.pool_until || isoDate(addMonths(new Date().toISOString(), 12)) })} />
        <span><b>Possible hire</b>: keep this person in mind for future jobs, even if there’s no opening for them now.</span></label>
      {on && (
        <div className="form-grid" style={{ marginTop: 10 }}>
          <label className="check-line full"><input type="checkbox" checked={!!Number(f.pool_consent)} onChange={(e) => setF({ ...f, pool_consent: e.target.checked ? 1 : 0 })} />
            <span>They agreed we may keep their CV for future jobs (POPIA).</span></label>
          <label className="field">Keep until<input type="date" value={f.pool_until || ''} onChange={(e) => setF({ ...f, pool_until: e.target.value })} /></label>
          <label className="field">Why / for what kind of role<input value={f.pool_note || ''} onChange={(e) => setF({ ...f, pool_note: e.target.value })} placeholder="e.g. Great with customers, ideal for weekend sales" /></label>
        </div>
      )}
    </div>
  )
}

/** Card on the candidate page with a one-tap Save / Remove. */
export function PoolCard({ c, onChanged }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const on = inPool(c)
  const remove = async () => {
    const prev = { pool_consent: c.pool_consent, pool_until: c.pool_until, pool_note: c.pool_note }
    await api.post('possible_hire', { id: c.id, on: 0 }); onChanged()
    toast('Removed from possible hires', { action: { label: 'Undo', onClick: async () => { await api.post('possible_hire', { id: c.id, on: 1, ...prev }); onChanged() } } })
  }
  return (
    <div className={`card pool-card ${on ? 'on' : ''}`}>
      <div className="card-head"><h2>{on ? 'Possible hire' : 'Possible hire?'}</h2>
        {on ? <button className="btn sm ghost" onClick={remove}>Remove</button> : null}</div>
      <div className="card-body stack" style={{ gap: 8 }}>
        {on ? (
          <>
            <span className="small">Kept for future jobs until <b>{fmtDate(c.pool_until)}</b>{c.pool_note ? `: ${c.pool_note}` : ''}</span>
            {!Number(c.pool_consent) && <LevelBadge level="warning">Ask them if we may keep their CV for future jobs</LevelBadge>}
            {poolExpired(c) && <LevelBadge level="serious">Keep-until date has passed: renew or remove</LevelBadge>}
            <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>Edit</button>
          </>
        ) : (
          <>
            <span className="small muted">Good person but no opening right now? Keep them for the next job.</span>
            <button className="btn primary" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>Save as possible hire</button>
          </>
        )}
      </div>
      {open && <PoolModal c={c} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onChanged(); toast('Saved as possible hire') }} />}
    </div>
  )
}

function PoolModal({ c, onClose, onSaved }) {
  const [f, setF] = useState({ possible_hire: 1, pool_consent: c.pool_consent || 0, pool_until: c.pool_until || isoDate(addMonths(new Date().toISOString(), 12)), pool_note: c.pool_note || '' })
  const save = async () => { await api.post('possible_hire', { id: c.id, on: 1, ...f }); onSaved() }
  return (
    <Modal title={`${fullName(c)} as a possible hire`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <PoolFields f={f} setF={(x) => setF({ ...x, possible_hire: 1 })} />
    </Modal>
  )
}

/** List used on Candidates (tab) and Employees (section). */
export function PoolList({ compact }) {
  const d = useData()
  const list = d.all.candidates.filter(inPool).filter((c) => d.store === 'all' || String(c.store_id) === d.store || String(c.other_stores || '').split(',').includes(d.store))
    .sort((a, b) => (autoReview(b)?.score ?? -1) - (autoReview(a)?.score ?? -1) || Number(b.rating) - Number(a.rating))
  if (list.length === 0) return <div className="card card-pad empty"><p>No possible hires yet.</p><p className="small">Open a candidate you liked and press <b>Save as possible hire</b>. They’ll wait here for the next opening.</p></div>
  return (
    <div className="card table-wrap">
      <table>
        <thead><tr><th>Possible hire</th><th>Store</th><th>Last stage</th><th>First review</th><th>Keep until</th>{!compact && <th>Note</th>}</tr></thead>
        <tbody>
          {list.map((c) => {
            const rv = autoReview(c), fit = rv ? FIT[rv.fit] || FIT.unknown : null
            return (
              <tr key={c.id} onClick={() => go(`candidates/${c.id}`)}>
                <td className="name-cell"><b>{fullName(c)}</b><span>{c.phone || c.email || 'No contact details'}</span></td>
                <td>{d.storeName(c.store_id)}</td>
                <td className="small">{stageLabel(c.stage)}</td>
                <td>{rv ? <span className={`score-chip ${fit.level}`}>{rv.score ?? '?'}</span> : <span className="muted small">—</span>}</td>
                <td className="small nowrap">{poolExpired(c) ? <LevelBadge level="serious">Ended {fmtDate(c.pool_until)}</LevelBadge> : fmtDate(c.pool_until)}
                  {!Number(c.pool_consent) && <div><LevelBadge level="warning">No OK to keep yet</LevelBadge></div>}</td>
                {!compact && <td className="small">{c.pool_note || '—'}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
