import { useMemo, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import {
  STAGES, ACTIVE_STAGES, CHECKS, TRANSPORT, transportLabel, logisticsFlags, verificationSummary, checksFor,
  parseDate, daysBetween, median, pct, toCsv, downloadFile, fullName, stageLabel, fmtDate, optLabel, AVAILABILITY,
} from '../lib.js'
import { Bars, Icon, ConfirmModal, HelpTip, useToast } from '../components/ui.jsx'
import MonthlyReports from '../components/MonthlyReports.jsx'

const PERIODS = [
  { key: '30', label: 'Last 30 days' }, { key: '90', label: 'Last 3 months' }, { key: '365', label: 'Last 12 months' },
  { key: 'all', label: 'All time' }, { key: 'custom', label: 'Custom…' },
]
const PUBLIC = ['minibus_taxi', 'bus', 'train', 'walk', 'lift_club', 'bicycle']

export default function Reports() {
  const d = useData()
  const toast = useToast()
  const [period, setPeriod] = useState('90')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [personal, setPersonal] = useState(false)

  // Candidates who applied inside the chosen window (store filter comes from the sidebar picker).
  const range = useMemo(() => {
    if (period === 'all') return [null, null]
    if (period === 'custom') return [from ? new Date(from) : null, to ? new Date(to + 'T23:59:59') : null]
    return [new Date(Date.now() - Number(period) * 864e5), null]
  }, [period, from, to])
  const inRange = (s) => { const t = parseDate(s); return (!range[0] || t >= range[0]) && (!range[1] || t <= range[1]) }
  const cands = d.candidates.filter((c) => inRange(c.created_at))
  const hired = cands.filter((c) => c.stage === 'hired')
  const closed = cands.filter((c) => ['rejected', 'withdrawn'].includes(c.stage))
  const daysToHire = hired.map((c) => daysBetween(c.created_at, c.hired_at || c.updated_at))
  const problems = cands.filter((c) => verificationSummary(c.id, d.checks).failed > 0)
  const vacancyOf = (c) => d.all.vacancies.find((v) => v.id === c.vacancy_id)

  const group = (key) => {
    const m = new Map()
    for (const c of cands) { const k = key(c) || 'Not recorded'; if (!m.has(k)) m.set(k, []); m.get(k).push(c) }
    return [...m.entries()]
  }
  const sourceRows = group((c) => c.source).map(([source, cs]) => {
    const h = cs.filter((c) => c.stage === 'hired')
    return {
      source, applications: cs.length, active: cs.filter((c) => ACTIVE_STAGES.includes(c.stage)).length, hired: h.length,
      hireRate: pct(h.length, cs.length), medianDays: median(h.map((c) => daysBetween(c.created_at, c.hired_at || c.updated_at))),
      problems: cs.filter((c) => verificationSummary(c.id, d.checks).failed > 0).length,
    }
  }).sort((a, b) => b.hired - a.hired || b.applications - a.applications)

  const storeRows = d.stores.filter((s) => d.store === 'all' || String(s.id) === d.store).map((s) => {
    const cs = cands.filter((c) => c.store_id === s.id)
    const h = cs.filter((c) => c.stage === 'hired')
    return {
      store: s.name.replace('Cash Converters ', '') + (Number(s.active ?? 1) ? '' : ' (archived)'),
      openRoles: d.all.vacancies.filter((v) => v.store_id === s.id && v.status === 'open').length,
      applications: cs.length, active: cs.filter((c) => ACTIVE_STAGES.includes(c.stage)).length, hired: h.length,
      hireRate: pct(h.length, cs.length), medianDays: median(h.map((c) => daysBetween(c.created_at, c.hired_at || c.updated_at))),
      notSuccessful: cs.filter((c) => c.stage === 'rejected').length,
      publicTransport: pct(cs.filter((c) => PUBLIC.includes(c.transport)).length, cs.filter((c) => c.transport).length),
    }
  })

  // Applications per month for the last 12 months (independent of the period filter, so the trend is always visible).
  const months = useMemo(() => {
    const out = []
    const now = new Date()
    for (let i = 11; i >= 0; i--) {
      const m = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`
      out.push({ key, label: m.toLocaleDateString('en-ZA', { month: 'short' }), apps: 0, hires: 0 })
    }
    for (const c of d.candidates) {
      const a = out.find((o) => o.key === String(c.created_at).slice(0, 7)); if (a) a.apps++
      if (c.hired_at) { const h = out.find((o) => o.key === String(c.hired_at).slice(0, 7)); if (h) h.hires++ }
    }
    return out
  }, [d.candidates])

  const reasons = group((c) => (c.stage === 'rejected' ? (c.close_reason || 'No reason recorded') : null))
    .filter(([k]) => k !== 'Not recorded').map(([label, cs]) => ({ label, value: cs.length })).sort((a, b) => b.value - a.value)

  const checkRows = CHECKS.map((ch) => {
    const st = cands.map((c) => checksFor(c.id, d.checks)[ch.key]?.status || 'pending')
    return { check: ch.label, verified: st.filter((s) => s === 'passed').length, problem: st.filter((s) => s === 'failed').length, na: st.filter((s) => s === 'na').length, pending: st.filter((s) => s === 'pending').length }
  })

  const transport = TRANSPORT.map((t) => ({ label: t.label, value: cands.filter((c) => c.transport === t.key).length }))
    .concat([{ label: 'Not discussed yet', value: cands.filter((c) => !c.transport).length }]).filter((x) => x.value)
  const withTravel = cands.filter((c) => c.transport)
  const travelFlags = cands.filter((c) => ACTIVE_STAGES.includes(c.stage) && logisticsFlags(c, vacancyOf(c)).some((f) => f.level === 'serious'))

  // ---- exports
  const periodLabel = period === 'custom' ? `${from || 'start'} to ${to || 'today'}` : PERIODS.find((p) => p.key === period).label
  const scopeLabel = d.store === 'all' ? 'all-stores' : d.storeName(d.store).toLowerCase().replace(/\s+/g, '-')
  const stamp = new Date().toISOString().slice(0, 10)
  const save = async (what, rows, columns, isPersonal = false) => {
    if (!rows.length) { toast('Nothing to export for this period'); return }
    downloadFile(`${what}-${scopeLabel}-${stamp}.csv`, toCsv(rows, columns))
    api.post('log_export', { what, rows: rows.length, personal: isPersonal }).catch(() => {})
    toast(`Exported ${rows.length} rows`)
  }
  const candColumns = (withPersonal) => [
    { label: 'Ref', value: (c) => `C${c.id}` },
    ...(withPersonal ? [
      { label: 'First name', value: 'first_name' }, { label: 'Last name', value: 'last_name' }, { label: 'Email', value: 'email' },
      { label: 'Phone', value: 'phone' }, { label: 'ID / passport', value: 'id_number' }, { label: 'Home area', value: 'home_area' },
    ] : []),
    { label: 'Store', value: (c) => d.storeName(c.store_id) },
    { label: 'Role', value: (c) => d.vacancyTitle(c.vacancy_id) },
    { label: 'Source', value: 'source' },
    { label: 'Stage', value: (c) => stageLabel(c.stage) },
    { label: 'Applied', value: (c) => String(c.created_at).slice(0, 10) },
    { label: 'Hired on', value: (c) => (c.hired_at ? String(c.hired_at).slice(0, 10) : '') },
    { label: 'Days to hire', value: (c) => (c.stage === 'hired' ? daysBetween(c.created_at, c.hired_at || c.updated_at) : '') },
    { label: 'Reason not successful', value: (c) => (c.stage === 'rejected' ? c.close_reason : '') },
    { label: 'Checks done', value: (c) => { const v = verificationSummary(c.id, d.checks); return `${v.done}/${v.total}` } },
    { label: 'Check problems', value: (c) => verificationSummary(c.id, d.checks).failed },
    { label: 'POPIA consent', value: (c) => (Number(c.consent_given) ? 'Yes' : 'No') },
    { label: 'Transport', value: (c) => (c.transport ? transportLabel(c.transport) : '') },
    { label: 'Travel minutes', value: 'commute_minutes' },
    { label: 'Transport R/month', value: 'transport_cost' },
    { label: 'Availability', value: (c) => optLabel(AVAILABILITY, c.availability || '') },
    { label: 'Rating', value: 'rating' },
  ]
  const exportAudit = async () => {
    const r = await api.get('audit')
    save('audit-log', r.rows, [
      { label: 'When', value: 'created_at' }, { label: 'User', value: 'user_name' }, { label: 'Action', value: 'action' },
      { label: 'Candidate ref', value: (a) => (a.candidate_id ? `C${a.candidate_id}` : '') }, { label: 'Detail', value: 'detail' },
    ])
  }

  // Payroll only gets the monthly pay & staff reports, not recruitment analytics.
  if (!d.can('reports.view')) return (
    <div className="reports">
      <div className="page-head"><div><h1>Reports</h1><p>Monthly pay and staff reports</p></div></div>
      <MonthlyReports />
    </div>
  )
  return (
    <div className="reports">
      <div className="page-head">
        <div><h1>Reports</h1><p>{d.store === 'all' ? 'All stores' : d.storeName(d.store)} · {periodLabel} · {cands.length} applications</p></div>
        <button className="btn no-print" onClick={() => window.print()}><Icon name="download" />Print / save as PDF</button>
      </div>

      {d.can('reports.monthly') && <MonthlyReports />}

      <div className="filters no-print">
        <div className="seg">{PERIODS.map((p) => <button key={p.key} className={period === p.key ? 'on' : ''} onClick={() => setPeriod(p.key)}>{p.label}</button>)}</div>
        {period === 'custom' && <>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        </>}
      </div>

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Stat label="Applications" value={cands.length} note={`${cands.filter((c) => ACTIVE_STAGES.includes(c.stage)).length} still in progress`} />
        <Stat label="Hired" value={hired.length} note={`${pct(hired.length, cands.length)}% of applications`} />
        <Stat label="Median days to hire" value={median(daysToHire) ?? '—'} note="From application to hired" />
        <Stat label="Problems found in checks" value={problems.length} note={`${pct(problems.length, cands.length)}% of applications`} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><h2>Applications and hires per month</h2><span className="small muted">Last 12 months</span></div>
        <div className="card-body"><Columns data={months} /></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><div><h2>Which sources work<HelpTip topic="sourcesTable" /></h2><p className="small muted" style={{ margin: '2px 0 0' }}>Spend effort where hires come from, not just applications</p></div></div>
        <div className="card-body table-wrap">
          <table className="static">
            <thead><tr><th>Source</th><th className="num">Applications</th><th className="num">In progress</th><th className="num">Hired</th><th className="num">Hire rate</th><th className="num">Median days to hire</th><th className="num">Check problems</th></tr></thead>
            <tbody>{sourceRows.map((r) => (
              <tr key={r.source}><td>{r.source}</td><td className="num">{r.applications}</td><td className="num">{r.active}</td><td className="num"><b>{r.hired}</b></td>
                <td className="num">{r.hireRate}%</td><td className="num">{r.medianDays ?? '—'}</td><td className="num">{r.problems || '—'}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><h2>Store comparison<HelpTip topic="stores" /></h2></div>
        <div className="card-body table-wrap">
          <table className="static">
            <thead><tr><th>Store</th><th className="num">Open roles</th><th className="num">Applications</th><th className="num">In progress</th><th className="num">Hired</th><th className="num">Hire rate</th><th className="num">Median days to hire</th><th className="num">Not successful</th><th className="num">Use public transport</th></tr></thead>
            <tbody>{storeRows.map((r) => (
              <tr key={r.store}><td>{r.store}</td><td className="num">{r.openRoles}</td><td className="num">{r.applications}</td><td className="num">{r.active}</td>
                <td className="num"><b>{r.hired}</b></td><td className="num">{r.hireRate}%</td><td className="num">{r.medianDays ?? '—'}</td>
                <td className="num">{r.notSuccessful}</td><td className="num">{r.publicTransport}%</td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><h2>Why candidates were not successful</h2></div>
          <div className="card-body">{reasons.length ? <Bars data={reasons} /> : <div className="empty small">No unsuccessful candidates in this period.</div>}</div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Where they are in the process</h2></div>
          <div className="card-body"><Bars data={STAGES.map((s) => ({ label: s.label, value: cands.filter((c) => c.stage === s.key).length })).filter((x) => x.value)} /></div>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><div><h2>How candidates travel</h2>
            <p className="small muted" style={{ margin: '2px 0 0' }}>{pct(withTravel.filter((c) => PUBLIC.includes(c.transport)).length, withTravel.length)}% rely on public transport, walking or lifts ·
              median {median(withTravel.map((c) => Number(c.commute_minutes) || null)) ?? '—'} min each way</p></div></div>
          <div className="card-body">
            <Bars data={transport} />
            {travelFlags.length > 0 && <a href="#/candidates" className="alert serious" style={{ marginTop: 12, color: 'inherit', textDecoration: 'none' }}>
              <Icon name="alert" /><span className="grow">{travelFlags.length} candidate(s) in progress have a serious travel concern for their role’s hours or pay.</span></a>}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Verification results</h2></div>
          <div className="card-body table-wrap">
            <table className="static">
              <thead><tr><th>Check</th><th className="num">Verified</th><th className="num">Problem</th><th className="num">N/A</th><th className="num">Pending</th></tr></thead>
              <tbody>{checkRows.map((r) => <tr key={r.check}><td className="small">{r.check}</td><td className="num">{r.verified}</td><td className="num">{r.problem ? <b style={{ color: 'var(--critical)' }}>{r.problem}</b> : 0}</td><td className="num">{r.na}</td><td className="num">{r.pending}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card no-print">
        <div className="card-head"><div><h2>Export data</h2><p className="small muted" style={{ margin: '2px 0 0' }}>CSV files open in Excel or Google Sheets. They use the store and period selected above. Every export is written to the audit log.</p></div></div>
        <div className="card-body grid grid-3">
          <ExportTile title="Candidates (anonymised)" note="Stage, source, dates, checks and travel. No names, contact details or ID numbers. Safe to share with an advisor."
            onClick={() => save('candidates-anonymised', cands, candColumns(false))} />
          {d.can('candidates.export') && <ExportTile title="Candidates with personal info" note="Includes names, contact details and ID numbers. Handle under POPIA: don’t email it around, and delete it when done."
            danger onClick={() => setPersonal(true)} />}
          <ExportTile title="Source report" note="Applications, hires and hire rate per source." onClick={() => save('source-report', sourceRows, [
            { label: 'Source', value: 'source' }, { label: 'Applications', value: 'applications' }, { label: 'In progress', value: 'active' },
            { label: 'Hired', value: 'hired' }, { label: 'Hire rate %', value: 'hireRate' }, { label: 'Median days to hire', value: 'medianDays' }, { label: 'Check problems', value: 'problems' },
          ])} />
          <ExportTile title="Store report" note="One row per store." onClick={() => save('store-report', storeRows, [
            { label: 'Store', value: 'store' }, { label: 'Open roles', value: 'openRoles' }, { label: 'Applications', value: 'applications' }, { label: 'In progress', value: 'active' },
            { label: 'Hired', value: 'hired' }, { label: 'Hire rate %', value: 'hireRate' }, { label: 'Median days to hire', value: 'medianDays' },
            { label: 'Not successful', value: 'notSuccessful' }, { label: 'Public transport %', value: 'publicTransport' },
          ])} />
          <ExportTile title="Vacancies" note="All roles with hours, pay and applicant counts." onClick={() => save('vacancies', d.vacancies, [
            { label: 'Role', value: 'title' }, { label: 'Store', value: (v) => d.storeName(v.store_id) }, { label: 'Type', value: 'employment_type' },
            { label: 'Status', value: 'status' }, { label: 'Monthly pay', value: 'salary' }, { label: 'Shift', value: (v) => (v.shift_start ? `${v.shift_start}-${v.shift_end}` : '') },
            { label: 'Weekends', value: (v) => (Number(v.weekends) ? 'Yes' : 'No') }, { label: 'Closing date', value: 'closing_date' },
            { label: 'Applicants', value: (v) => d.all.candidates.filter((c) => c.vacancy_id === v.id).length },
            { label: 'Hired', value: (v) => d.all.candidates.filter((c) => c.vacancy_id === v.id && c.stage === 'hired').length },
          ])} />
          {d.can('audit.view') && <ExportTile title="Audit log" note="The last 300 actions: who did what and when." onClick={exportAudit} />}
        </div>
      </div>

      {personal && (
        <ConfirmModal title="Export personal information" confirmLabel="Download CSV" onClose={() => setPersonal(false)}
          onConfirm={async () => { await save('candidates-personal', cands, candColumns(true), true); setPersonal(false) }}>
          <p style={{ margin: 0 }}>This file will contain names, phone numbers, emails and ID numbers for {cands.length} candidates.
            Under POPIA you are responsible for keeping it safe: keep it on a password-protected device, don’t forward it, and delete it once you’re done.</p>
        </ConfirmModal>
      )}
      <p className="print-only small muted">Printed {fmtDate(new Date().toISOString())} by {d.user.name}. Confidential: contains recruitment information.</p>
    </div>
  )
}

const Stat = ({ label, value, note }) => (
  <div className="card card-pad"><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></div>
)

const ExportTile = ({ title, note, onClick, danger }) => (
  <button className="card card-pad export-tile" onClick={onClick}>
    <span className="row" style={{ gap: 8 }}><Icon name="download" /><b>{title}</b></span>
    <span className="small muted">{note}</span>
    {danger && <span className="badge critical" style={{ justifySelf: 'start' }}>Contains personal data</span>}
  </button>
)

/** Monthly columns: applications (accent) with hires as a label in the cap. One measure on one axis. */
function Columns({ data }) {
  const max = Math.max(1, ...data.map((d) => d.apps))
  return (
    <div className="columns" role="table" aria-label="Applications per month">
      {data.map((m) => (
        <div key={m.key} className="col" role="row" title={`${m.label}: ${m.apps} applications, ${m.hires} hired`}>
          <span className="col-val" role="cell">{m.apps || ''}</span>
          <span className="col-bar" style={{ height: `${(m.apps / max) * 100}%` }} />
          <span className="col-label" role="cell">{m.label}</span>
          <span className="col-sub" role="cell">{m.hires ? `${m.hires} hired` : ''}</span>
        </div>
      ))}
    </div>
  )
}
