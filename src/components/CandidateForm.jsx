import { useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import { SOURCES, CONSENT_METHODS, TRANSPORT, LICENCES, AVAILABILITY, LATE_OK, parseSaId, findDuplicates, fullName, logisticsFlags } from '../lib.js'
import { LevelBadge } from './ui.jsx'
import { PoolFields } from './Pool.jsx'
import { Modal, Stars } from './ui.jsx'

const today = () => new Date().toISOString().slice(0, 10)

export default function CandidateForm({ candidate, onClose, onSaved }) {
  const d = useData()
  const [f, setF] = useState(() => candidate ? { ...candidate, other_stores: parseStores(candidate.other_stores) } : {
    store_id: d.store !== 'all' ? Number(d.store) : d.activeStores[0]?.id, vacancy_id: '', first_name: '', last_name: '',
    email: '', phone: '', id_type: 'sa_id', id_number: '', nationality: 'South African', source: '', source_detail: '',
    consent_given: 0, consent_method: CONSENT_METHODS[0], consent_date: today(), rating: 0, summary: '',
    home_area: '', transport: '', commute_minutes: '', transport_cost: '', licence: '', availability: '', late_shift_ok: '', other_stores: [],
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value })

  const idInfo = f.id_type === 'sa_id' ? parseSaId(f.id_number) : null
  const dups = findDuplicates({ ...f, id: candidate?.id }, d.all.candidates)
  const vacancy = d.all.vacancies.find((v) => v.id === Number(f.vacancy_id))
  const travel = logisticsFlags(f, vacancy)
  const vacancies = d.all.vacancies.filter((v) => v.store_id === Number(f.store_id) && (v.status === 'open' || v.id === Number(f.vacancy_id)))

  const save = async () => {
    setError('')
    if (!Number(f.consent_given)) return setError('Record the candidate’s POPIA consent before saving.')
    if (!f.source) return setError('Choose where this CV came from — needed to track sources.')
    setBusy(true)
    try {
      const r = await api.post('candidate_save', { ...f, vacancy_id: f.vacancy_id || null })
      await d.reload(); onSaved?.(r.candidate)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal title={candidate ? `Edit ${fullName(candidate)}` : 'Add candidate'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save candidate'}</button></>}>
      <div className="form-grid">
        <label className="field">Store
          <select value={f.store_id} disabled={d.activeStores.length < 2} onChange={(e) => setF({ ...f, store_id: Number(e.target.value), vacancy_id: '' })}>
            {d.activeStores.map((s) => <option key={s.id} value={s.id}>{s.name.replace('Cash Converters ', '')}</option>)}
          </select>
        </label>
        <label className="field">Applying for
          <select value={f.vacancy_id || ''} onChange={set('vacancy_id')}>
            <option value="">General application / no specific role</option>
            {vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
          </select>
        </label>
        <label className="field">First name<input value={f.first_name} onChange={set('first_name')} /></label>
        <label className="field">Last name<input value={f.last_name} onChange={set('last_name')} /></label>
        <label className="field">Email<input type="email" value={f.email || ''} onChange={set('email')} /></label>
        <label className="field">Cellphone<input type="tel" value={f.phone || ''} onChange={set('phone')} placeholder="072 123 4567" /></label>
        <label className="field">ID type
          <select value={f.id_type} onChange={set('id_type')}>
            <option value="sa_id">South African ID</option>
            <option value="passport">Passport (foreign national)</option>
          </select>
        </label>
        <label className="field">{f.id_type === 'sa_id' ? 'SA ID number' : 'Passport number'}
          <input className="mono" value={f.id_number || ''} onChange={set('id_number')} inputMode={f.id_type === 'sa_id' ? 'numeric' : 'text'} />
          {idInfo && (idInfo.valid
            ? <span className="hint" style={{ color: 'var(--good)' }}>✓ Valid · born {idInfo.dob} (age {idInfo.age}) · {idInfo.citizenship}</span>
            : <span className="hint" style={{ color: 'var(--critical)' }}>✗ {idInfo.reason}</span>)}
          {f.id_type === 'passport' && <span className="hint">Foreign nationals need a valid work permit — verify on the checklist.</span>}
        </label>
        {dups.length > 0 && (
          <div className="full alert serious">
            <span className="grow"><b>Possible duplicate.</b> Matches {dups.map((o) => `${fullName(o)} (${o._matchOn.join(', ')}, ${d.storeName(o.store_id)})`).join('; ')}.
              Check whether this person applied before or is using someone else’s details.</span>
          </div>
        )}
        <label className="field">Where did this CV come from?
          <select value={f.source || ''} onChange={set('source')}>
            <option value="">Choose source…</option>
            {SOURCES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="field">Source details <span className="hint">Referrer’s name, ad link, agency name…</span>
          <input value={f.source_detail || ''} onChange={set('source_detail')} />
        </label>
        <div className="full logistics-box">
          <h3>Location &amp; travel</h3>
          <p className="small muted" style={{ margin: '2px 0 0' }}>Ask how they’ll actually get to work. Many candidates rely on taxis, buses or lifts, so the shift times matter.</p>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label className="field">Home area <span className="hint">Suburb or township only, e.g. Tembisa, Alexandra</span>
              <input value={f.home_area || ''} onChange={set('home_area')} />
            </label>
            <label className="field">How will they get to work?
              <select value={f.transport || ''} onChange={set('transport')}>
                <option value="">Not discussed yet</option>
                {TRANSPORT.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </label>
            <label className="field">Travel time, one way (minutes)
              <input type="number" min="0" max="600" inputMode="numeric" value={f.commute_minutes ?? ''} onChange={set('commute_minutes')} />
            </label>
            <label className="field">Transport cost per month (R)
              <input type="number" min="0" inputMode="numeric" value={f.transport_cost ?? ''} onChange={set('transport_cost')} placeholder="e.g. 1200" />
            </label>
            <label className="field">Can work early / late shifts?
              <select value={f.late_shift_ok || ''} onChange={set('late_shift_ok')}>{LATE_OK.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
            </label>
            <label className="field">Availability
              <select value={f.availability || ''} onChange={set('availability')}>{AVAILABILITY.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
            </label>
            <label className="field">Driver’s licence
              <select value={f.licence || ''} onChange={set('licence')}>{LICENCES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
            </label>
            {d.activeStores.length > 1 && (
              <div className="field">Would also work at
                <div className="row" style={{ gap: 12 }}>
                  {d.activeStores.filter((s) => s.id !== Number(f.store_id)).map((s) => (
                    <label key={s.id} className="check-line" style={{ fontWeight: 400 }}>
                      <input type="checkbox" checked={f.other_stores.includes(s.id)}
                        onChange={(e) => setF({ ...f, other_stores: e.target.checked ? [...f.other_stores, s.id] : f.other_stores.filter((x) => x !== s.id) })} />
                      {s.name.replace('Cash Converters ', '')}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          {travel.length > 0 && f.transport && (
            <div className="row" style={{ gap: 6, marginTop: 10 }}>{travel.map((t, i) => <LevelBadge key={i} level={t.level}>{t.text}</LevelBadge>)}</div>
          )}
        </div>
        <label className="field full">Notes / summary
          <textarea value={f.summary || ''} onChange={set('summary')} placeholder="Experience, availability, first impressions" />
        </label>
        <div className="field full">Overall rating <Stars value={f.rating} onChange={(n) => setF({ ...f, rating: n })} /></div>
        <PoolFields f={f} setF={setF} />

        <div className="full consent-box">
          <label className="check-line">
            <input type="checkbox" checked={!!Number(f.consent_given)} onChange={set('consent_given')} />
            <span><b>The candidate has consented</b> to us keeping their CV and personal information for recruitment, and to us verifying their ID,
              qualifications, references and, where relevant to the role, criminal and credit records. (POPIA s11 &amp; s18)</span>
          </label>
          <div className="form-grid">
            <label className="field">How consent was given
              <select value={f.consent_method || ''} onChange={set('consent_method')}>{CONSENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
            </label>
            <label className="field">Date<input type="date" value={f.consent_date || ''} onChange={set('consent_date')} /></label>
          </div>
          <span className="small muted">Tip: upload the signed consent form under Documents after saving.</span>
        </div>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
    </Modal>
  )
}

function parseStores(v) {
  return Array.isArray(v) ? v : String(v || '').split(',').filter(Boolean).map(Number)
}
