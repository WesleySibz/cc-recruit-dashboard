import { useMemo, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import {
  EMP_STATUS, optLabel, employeeName, reviewDue, fmtDate, scoreLabel, toCsv, downloadFile, transportLabel, parseSaId, TRANSPORT,
} from '../lib.js'
import { Icon, Modal, LevelBadge, useToast, go } from '../components/ui.jsx'
import { readSpreadsheet, normaliseDate } from '../xlsx.js'
import { PoolList, inPool } from '../components/Pool.jsx'

export default function Employees() {
  const d = useData()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('current')
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(() => window.location.hash.includes('?import'))
  const cycle = d.settings.review_cycle_months || 6

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (d.employees || [])
      .filter((e) => d.store === 'all' || String(e.store_id) === d.store)
      .filter((e) => (status === 'current' ? e.status !== 'left' : status === 'all' ? true : e.status === status))
      .filter((e) => !term || [e.first_name, e.last_name, e.employee_no, e.position, e.id_number, e.phone].join(' ').toLowerCase().includes(term))
      .map((e) => ({ e, due: reviewDue(e, d.reviews || [], cycle) }))
      .sort((a, b) => (a.due?.days ?? 9e9) - (b.due?.days ?? 9e9))
  }, [d, q, status, cycle])

  const overdue = rows.filter((r) => r.due?.overdue).length
  const exportCsv = () => {
    const cols = [
      { label: 'Employee no', value: (r) => r.e.employee_no }, { label: 'First name', value: (r) => r.e.first_name }, { label: 'Last name', value: (r) => r.e.last_name },
      { label: 'Store', value: (r) => d.storeName(r.e.store_id) }, { label: 'Position', value: (r) => r.e.position }, { label: 'Status', value: (r) => optLabel(EMP_STATUS, r.e.status) },
      { label: 'Start date', value: (r) => r.e.start_date }, { label: 'End date', value: (r) => r.e.end_date }, { label: 'ID number', value: (r) => r.e.id_number },
      { label: 'Phone', value: (r) => r.e.phone }, { label: 'Email', value: (r) => r.e.email }, { label: 'Transport', value: (r) => (r.e.transport ? transportLabel(r.e.transport) : '') },
      { label: 'Last review', value: (r) => r.due?.last?.review_date || '' }, { label: 'Last score (1-5)', value: (r) => r.due?.last?.overall ?? '' },
      { label: 'Next review due', value: (r) => (r.due ? r.due.due.toISOString().slice(0, 10) : '') },
    ]
    downloadFile(`employees-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, cols))
    api.post('log_export', { what: 'employees', rows: rows.length, personal: true }).catch(() => {})
    toast(`Exported ${rows.length} employees`)
  }

  return (
    <>
      <div className="page-head">
        <div><h1>Employees</h1><p>{rows.length} shown{overdue ? ` · ${overdue} review${overdue > 1 ? 's' : ''} overdue` : ''} · reviews every {cycle} months, probation after 3</p></div>
        <div className="row">
          {d.can('employees.import') && <button className="btn" onClick={exportCsv}><Icon name="download" />Export to Excel (CSV)</button>}
          {d.can('employees.import') && <button className="btn" onClick={() => setImporting(true)}><Icon name="file" />{d.prefs.excelLink ? 'Import / sync Excel' : 'Import from Excel'}</button>}
          <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />Add employee</button>
        </div>
      </div>
      <div className="filters">
        <input type="search" placeholder="Search name, employee no, position…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="current">Current staff</option>
          {EMP_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          <option value="all">Everyone, including past staff</option>
        </select>
      </div>
      <div className="card table-wrap">
        {rows.length === 0 ? (
          <div className="empty">
            <p>No employees yet.</p>
            <p className="small">Hired candidates appear here automatically. Bring in existing staff with <b>Import from Excel</b>.</p>
          </div>
        ) : (
          <table>
            <thead><tr><th>Employee</th><th>Store</th><th>Status</th><th>Started</th><th>Last review</th><th>Next review</th></tr></thead>
            <tbody>
              {rows.map(({ e, due }) => (
                <tr key={e.id} onClick={() => go(`employees/${e.id}`)}>
                  <td className="name-cell"><b>{employeeName(e)}</b><span>{e.position || 'No position set'}{e.employee_no ? ` · #${e.employee_no}` : ''}</span></td>
                  <td>{d.storeName(e.store_id)}</td>
                  <td><span className={`badge ${e.status === 'active' ? 'good' : e.status === 'probation' ? 'warning' : ''}`}>{optLabel(EMP_STATUS, e.status)}</span></td>
                  <td className="small nowrap">{fmtDate(e.start_date)}</td>
                  <td className="small">{due?.last ? <>{fmtDate(due.last.review_date)}<br /><span className="muted">{due.last.overall ?? '—'}/5 · {scoreLabel(due.last.overall)}</span></> : <span className="muted">None yet</span>}</td>
                  <td>{!due ? '—' : due.overdue ? <LevelBadge level="critical">Overdue {Math.abs(due.days)} days</LevelBadge>
                    : due.soon ? <LevelBadge level="warning">Due in {due.days} days</LevelBadge> : <span className="small muted">{fmtDate(due.due.toISOString())}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="spread" style={{ margin: '24px 0 10px' }}>
        <h2>Possible hires <span className="muted small">({d.all.candidates.filter(inPool).length})</span></h2>
        <a className="small" href="#/candidates?stage=pool">See all in Candidates</a>
      </div>
      <p className="small muted" style={{ margin: '0 0 10px' }}>People you liked but couldn’t hire yet. Contact them first when a job opens.</p>
      <PoolList compact />
      {adding && <EmployeeForm onClose={() => setAdding(false)} onSaved={(e) => { setAdding(false); go(`employees/${e.id}`) }} />}
      {importing && <ImportWizard onClose={() => setImporting(false)} />}
    </>
  )
}

export function EmployeeForm({ employee, onClose, onSaved }) {
  const d = useData()
  const [f, setF] = useState(() => ({
    store_id: d.store !== 'all' ? Number(d.store) : d.activeStores[0]?.id, employee_no: '', first_name: '', last_name: '', id_number: '', phone: '', email: '',
    position: '', start_date: new Date().toISOString().slice(0, 10), end_date: '', status: 'probation', home_area: '', transport: '', notes: '', ...employee,
  }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const idInfo = f.id_number ? parseSaId(f.id_number) : null
  const save = async () => {
    setErr('')
    if (!f.first_name.trim() || !f.last_name.trim()) return setErr('First and last name are required')
    setBusy(true)
    try { const r = await api.post('employee_save', f); await d.reload(); onSaved?.(r.employee) } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={employee ? `Edit ${employeeName(employee)}` : 'Add employee'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <label className="field">First name<input value={f.first_name} onChange={set('first_name')} /></label>
        <label className="field">Last name<input value={f.last_name} onChange={set('last_name')} /></label>
        <label className="field">Store
          <select value={f.store_id} disabled={d.activeStores.length < 2} onChange={(e) => setF({ ...f, store_id: Number(e.target.value) })}>
            {d.activeStores.map((s) => <option key={s.id} value={s.id}>{s.name.replace('Cash Converters ', '')}</option>)}
          </select>
        </label>
        <label className="field">Position<input value={f.position} onChange={set('position')} placeholder="e.g. Sales Assistant" /></label>
        <label className="field">Employee number<input value={f.employee_no} onChange={set('employee_no')} /></label>
        <label className="field">Status<select value={f.status} onChange={set('status')}>{EMP_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
        <label className="field">Start date<input type="date" value={f.start_date || ''} onChange={set('start_date')} /></label>
        <label className="field">End date <span className="hint">Only if they have left</span><input type="date" value={f.end_date || ''} onChange={set('end_date')} /></label>
        <label className="field">SA ID number<input className="mono" value={f.id_number} onChange={set('id_number')} />
          {idInfo && (idInfo.valid ? <span className="hint" style={{ color: 'var(--good)' }}>✓ Valid · born {idInfo.dob}</span> : <span className="hint" style={{ color: 'var(--critical)' }}>✗ {idInfo.reason}</span>)}
        </label>
        <label className="field">Cellphone<input type="tel" value={f.phone} onChange={set('phone')} /></label>
        <label className="field">Email<input type="email" value={f.email} onChange={set('email')} /></label>
        <label className="field">Gets to work by
          <select value={f.transport || ''} onChange={set('transport')}><option value="">Not recorded</option>{TRANSPORT.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
        </label>
        <label className="field full">Notes<textarea value={f.notes || ''} onChange={set('notes')} /></label>
      </div>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------ Excel import
const FIELDS = [
  { key: 'first_name', label: 'First name', guess: /^(first ?name|name|first|given|voornaam)$/i },
  { key: 'last_name', label: 'Last name', guess: /^(last ?name|surname|family ?name|van)$/i },
  { key: 'full_name', label: 'Full name (split into first + last)', guess: /^(full ?name|employee ?name|employee|staff ?name)$/i },
  { key: 'employee_no', label: 'Employee number', guess: /(emp(loyee)? ?(no|num|number|#|code)|staff ?(no|number)|payroll)/i },
  { key: 'store', label: 'Store / branch', guess: /^(store|branch|shop|site|location)$/i },
  { key: 'position', label: 'Position', guess: /(position|job ?title|title|role|designation)/i },
  { key: 'status', label: 'Status', guess: /^(status|employment status)$/i },
  { key: 'start_date', label: 'Start date', guess: /(start|engag|employ(ment)? ?date|date ?(joined|started)|hire ?date)/i },
  { key: 'end_date', label: 'End date', guess: /(end ?date|termination|date ?left|resign)/i },
  { key: 'id_number', label: 'ID number', guess: /(id ?(no|num|number)|identity)/i },
  { key: 'phone', label: 'Phone', guess: /(phone|cell|mobile|contact ?no)/i },
  { key: 'email', label: 'Email', guess: /e-?mail/i },
  { key: 'notes', label: 'Notes', guess: /(note|comment(?!.*review))/i },
  { key: 'review_date', label: 'Last review date', guess: /(review ?date|last ?review|appraisal ?date|evaluation ?date)/i },
  { key: 'review_overall', label: 'Last review score / rating', guess: /(rating|score|appraisal ?(score|result)|performance|kpi)/i },
  { key: 'review_comments', label: 'Last review comments', guess: /(review ?comment|feedback|appraisal ?comment|manager ?comment)/i },
  { key: 'reviewer', label: 'Reviewed by', guess: /(reviewer|reviewed ?by|appraiser|manager)$/i },
]

function ImportWizard({ onClose }) {
  const d = useData()
  const toast = useToast()
  const [book, setBook] = useState(null)
  const [sheet, setSheet] = useState(0)
  const [headerRow, setHeaderRow] = useState(0)
  const [map, setMap] = useState({})
  const [store, setStore] = useState(d.activeStores[0]?.id)
  const [update, setUpdate] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [link, setLink] = useState(d.prefs.excelLink || '')
  const [fetching, setFetching] = useState(false)

  const fromLink = async (url) => {
    setErr(''); setFetching(true)
    try {
      const r = await api.post('link_fetch', { url })
      const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))
      await load(new File([bytes], r.name))
      d.savePrefs({ excelLink: url, excelSynced: new Date().toISOString() })
      if (d.prefs.excelLink === url) setUpdate(true) // syncing again: update people already imported
    } catch (e) { setErr(e.message) } finally { setFetching(false) }
  }

  const rows = book?.sheets[sheet]?.rows || []
  const headers = (rows[headerRow] || []).map((h) => String(h).trim())

  const autoMap = (hdrs) => {
    const m = {}
    for (const f of FIELDS) {
      const i = hdrs.findIndex((h, idx) => f.guess.test(h) && !Object.values(m).includes(idx))
      if (i >= 0) m[f.key] = i
    }
    if (m.full_name !== undefined && (m.first_name !== undefined || m.last_name !== undefined)) delete m.full_name
    return m
  }
  const load = async (file) => {
    setErr(''); setResult(null)
    try {
      const b = await readSpreadsheet(file)
      // Header row = first row within the top 10 that has 3+ text cells.
      const hr = Math.max(0, b.sheets[0].rows.slice(0, 10).findIndex((r) => r.filter((c) => /[a-z]/i.test(String(c))).length >= 3))
      setBook(b); setSheet(0); setHeaderRow(hr); setMap(autoMap((b.sheets[0].rows[hr] || []).map(String)))
    } catch (e) { setErr(e.message) }
  }
  const pickSheet = (i) => {
    const r = book.sheets[i].rows
    const hr = Math.max(0, r.slice(0, 10).findIndex((x) => x.filter((c) => /[a-z]/i.test(String(c))).length >= 3))
    setSheet(i); setHeaderRow(hr); setMap(autoMap((r[hr] || []).map(String)))
  }

  const records = rows.slice(headerRow + 1).map((r, i) => {
    const v = (k) => (map[k] !== undefined && map[k] !== '' ? String(r[map[k]] ?? '').trim() : '')
    let first = v('first_name'), last = v('last_name')
    if (!first && !last && v('full_name')) {
      const full = v('full_name')
      if (full.includes(',')) { [last, first] = full.split(',').map((s) => s.trim()) } // "Mokoena, Thandi"
      else { const p = full.split(/\s+/); first = p.shift() || ''; last = p.join(' ') }
    }
    const status = v('status').toLowerCase()
    return {
      _row: headerRow + i + 2, first_name: first, last_name: last, employee_no: v('employee_no'), store: v('store'), position: v('position'),
      status: /left|resign|terminat|ex|former/.test(status) ? 'left' : /prob/.test(status) ? 'probation' : /notice/.test(status) ? 'notice' : status ? 'active' : '',
      start_date: normaliseDate(v('start_date')), end_date: normaliseDate(v('end_date')), id_number: v('id_number').replace(/\s/g, ''),
      phone: v('phone'), email: v('email'), notes: v('notes'),
      review_date: normaliseDate(v('review_date')), review_overall: v('review_overall').replace('%', '').replace(',', '.'),
      review_comments: v('review_comments'), reviewer: v('reviewer'),
    }
  }).filter((r) => Object.entries(r).some(([k, x]) => k !== '_row' && x))
  const problems = records.map((r) => {
    const p = []
    if (!r.first_name || !r.last_name) p.push('missing name')
    if (r.id_number && !parseSaId(r.id_number)?.valid) p.push('ID number fails check')
    if (r.review_overall && Number.isNaN(Number(r.review_overall))) p.push('rating is not a number')
    return p
  })
  const ok = problems.filter((p) => !p.includes('missing name')).length

  const run = async () => {
    setBusy(true); setErr('')
    try {
      const r = await api.post('employees_import', { rows: records, store_id: store, update_existing: update })
      setResult(r); await d.reload(); toast(`Imported: ${r.created} added, ${r.updated} updated`)
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal title="Import employees from Excel" onClose={onClose}
      footer={result ? <button className="btn primary" onClick={onClose}>Done</button>
        : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!book || !ok || busy || (map.first_name === undefined && map.full_name === undefined)} onClick={run}>{busy ? 'Importing…' : `Import ${ok} employees`}</button></>}>
      {result ? (
        <div className="stack" style={{ gap: 10 }}>
          <div className="alert good"><Icon name="check" /><span className="grow"><b>{result.created}</b> added, <b>{result.updated}</b> updated, <b>{result.skipped}</b> skipped, <b>{result.reviews}</b> past reviews brought in.</span></div>
          {result.errors.length > 0 && <div className="alert warning"><Icon name="alert" /><span className="grow">{result.errors.slice(0, 10).join(' · ')}{result.errors.length > 10 ? ` … and ${result.errors.length - 10} more` : ''}</span></div>}
        </div>
      ) : !book ? (
        <div className="dropzone">
          <p style={{ margin: 0 }}>Choose the Excel workbook (.xlsx) or CSV file with her staff list. One row per employee, with column headings in the first row.</p>
          <p className="small muted" style={{ margin: 0 }}>The file is read on this device. Only the rows you confirm are sent to the dashboard. Old review dates, scores and comments in the same sheet are brought in as past reviews.</p>
          <input type="file" accept=".xlsx,.xlsm,.csv" onChange={(e) => e.target.files[0] && load(e.target.files[0])} />
          <div className="or-line"><span>or use a link</span></div>
          <p className="small" style={{ margin: 0 }}>Is the sheet in <b>Google Sheets, OneDrive, SharePoint or Dropbox</b>? Click <b>Share</b> there, choose <b>Anyone with the link can view</b>, copy the link and paste it here.</p>
          <div className="row">
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/… or https://1drv.ms/…" style={{ flex: 1 }} />
            <button className="btn primary" disabled={!link || fetching} onClick={() => fromLink(link.trim())}>{fetching ? 'Loading…' : 'Load sheet'}</button>
          </div>
          {d.prefs.excelLink && <p className="small muted" style={{ margin: 0 }}>Saved link last synced {fmtDate(d.prefs.excelSynced)}. Loading it again updates everyone already imported.</p>}
        </div>
      ) : (
        <>
          <div className="form-grid">
            {book.sheets.length > 1 && <label className="field">Sheet<select value={sheet} onChange={(e) => pickSheet(Number(e.target.value))}>{book.sheets.map((s, i) => <option key={i} value={i}>{s.name} ({s.rows.length} rows)</option>)}</select></label>}
            <label className="field">Headings are in row
              <select value={headerRow} onChange={(e) => { const h = Number(e.target.value); setHeaderRow(h); setMap(autoMap((rows[h] || []).map(String))) }}>
                {rows.slice(0, 10).map((r, i) => <option key={i} value={i}>{i + 1}: {r.slice(0, 3).join(' | ').slice(0, 40)}</option>)}
              </select>
            </label>
            <label className="field">Store, if the sheet has no store column
              <select value={store} onChange={(e) => setStore(Number(e.target.value))}>{d.activeStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </label>
            <label className="check-line" style={{ alignSelf: 'end' }}><input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} />Update people already in the dashboard (matched by ID number, employee number or name)</label>
          </div>
          <div>
            <h3 style={{ marginBottom: 8 }}>Match the columns</h3>
            <div className="map-grid">
              {FIELDS.map((f) => (
                <label key={f.key} className="field">{f.label}
                  <select value={map[f.key] ?? ''} onChange={(e) => setMap({ ...map, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                    <option value="">Not in this sheet</option>
                    {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
          <div>
            <h3 style={{ marginBottom: 8 }}>Preview ({records.length} rows, {ok} ready)</h3>
            <div className="table-wrap" style={{ maxHeight: 260, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="static">
                <thead><tr><th>Row</th><th>Name</th><th>Position</th><th>Store</th><th>Started</th><th>Last review</th><th>Check</th></tr></thead>
                <tbody>{records.slice(0, 50).map((r, i) => (
                  <tr key={i}><td className="small muted">{r._row}</td><td>{r.first_name} {r.last_name}</td><td className="small">{r.position}</td><td className="small">{r.store || d.storeName(store)}</td>
                    <td className="small nowrap">{r.start_date}</td><td className="small">{r.review_date}{r.review_overall ? ` · ${r.review_overall}` : ''}</td>
                    <td>{problems[i].length ? <LevelBadge level={problems[i].includes('missing name') ? 'critical' : 'warning'}>{problems[i].join(', ')}</LevelBadge> : <LevelBadge level="good">OK</LevelBadge>}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}
