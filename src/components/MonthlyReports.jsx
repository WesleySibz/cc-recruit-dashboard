import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import { fmtDateTime, downloadFile, rand } from '../lib.js'
import { Icon, Modal, HelpTip, useToast } from './ui.jsx'

/** Month-by-month snapshots, created automatically on the last day of each month (and emailed if switched on). */
export default function MonthlyReports() {
  const d = useData()
  const toast = useToast()
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.get('monthly_reports').then((r) => setList(r.reports)).catch(() => setList([]))
  useEffect(() => { load() }, [])
  const thisMonth = new Date().toISOString().slice(0, 7)
  const monthEnd = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)

  const view = async (period) => setOpen(await api.get('monthly_report', { period }))
  const build = async () => {
    setBusy(true)
    try { await api.post('monthly_report_generate', { period: thisMonth }); await load(); await view(thisMonth); toast('Report updated with today’s figures') } finally { setBusy(false) }
  }
  const download = async (period) => { const r = await api.get('monthly_report', { period }); downloadFile(`monthly-report-${period}.csv`, r.csv); api.post('log_export', { what: `monthly report ${period}`, rows: 1 }).catch(() => {}) }

  return (
    <div className="card no-print" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <div><h2>Monthly reports<HelpTip topic="monthly" /></h2><p className="small muted" style={{ margin: '2px 0 0' }}>
          Created automatically on the last day of each month. Next: <b>{monthEnd.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}</b>
          {d.schedule?.notify_email !== '0' && d.inbox?.mailbox ? `, and emailed to ${d.inbox.mailbox}` : ''}.</p></div>
        <button className="btn" disabled={busy} onClick={build}>{busy ? 'Building…' : 'Preview this month so far'}</button>
      </div>
      <div className="card-body">
        {!list ? <span className="muted">Loading…</span> : list.length === 0 ? <div className="empty small">No monthly reports yet. The first one is created at the end of this month.</div> : (
          <div className="month-list">
            {list.map((r) => (
              <div key={r.period} className="month-item">
                <b>{new Date(r.period + '-01').toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}</b>
                <span className="small muted">{r.created_by === 'auto' ? 'Automatic' : 'Built by hand'} · {fmtDateTime(r.created_at)}</span>
                <span className="row" style={{ gap: 6 }}>
                  <button className="btn sm" onClick={() => view(r.period)}>View</button>
                  <button className="btn sm" onClick={() => download(r.period)}><Icon name="download" />Excel</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      {open && <ReportView r={open.report} csv={open.csv} onClose={() => setOpen(null)} />}
    </div>
  )
}

function ReportView({ r, csv, onClose }) {
  const t = r.totals
  return (
    <Modal title={`${r.label} report`} onClose={onClose}
      footer={<><button className="btn" onClick={() => downloadFile(`monthly-report-${r.period}.csv`, csv)}><Icon name="download" />Excel (CSV)</button>
        <button className="btn" onClick={() => window.print()}>Print</button><button className="btn primary" onClick={onClose}>Close</button></>}>
      <div className="print-area stack" style={{ gap: 14 }}>
        <div className="grid grid-3">
          <Mini label="Applications" value={t.applications} note={`${t.from_email} by email`} />
          <Mini label="Hired" value={t.hired} note={`${t.starters} started · ${t.leavers} left`} />
          <Mini label="Staff at month end" value={t.headcount} note={`${t.reviews_done} reviews done · ${r.reviews_overdue} overdue`} />
        </div>
        <div className="grid grid-3">
          <Mini label="Pay" value={rand(r.pay.total * 100)} note={`${r.pay.employees} people · ${r.pay.marked_paid} marked paid`} />
          <Mini label="Bonuses & incentives" value={rand((r.pay.bonuses_incentives || 0) * 100)} note={`Deductions ${rand((r.pay.deductions || 0) * 100)}`} />
          <Mini label="Missing consent" value={r.compliance.missing_consent} note="Candidates to follow up" />
        </div>
        <div className="table-wrap"><table className="static">
          <thead><tr><th>Store</th><th className="num">Applications</th><th className="num">Hired</th><th className="num">Days to hire</th><th className="num">Staff</th><th className="num">Started</th><th className="num">Left</th><th className="num">Reviews</th><th className="num">Avg score</th></tr></thead>
          <tbody>{r.stores.map((s) => (
            <tr key={s.store}><td>{s.store}</td><td className="num">{s.applications}</td><td className="num">{s.hired}</td><td className="num">{s.median_days_to_hire ?? '—'}</td>
              <td className="num">{s.headcount}</td><td className="num">{s.starters}</td><td className="num">{s.leavers}</td><td className="num">{s.reviews_done}</td><td className="num">{s.avg_review ?? '—'}</td></tr>
          ))}</tbody>
        </table></div>
        {r.sources.length > 0 && (
          <div className="table-wrap"><table className="static">
            <thead><tr><th>Where applications came from</th><th className="num">Applications</th><th className="num">Hired</th></tr></thead>
            <tbody>{r.sources.map((s) => <tr key={s.source}><td>{s.source}</td><td className="num">{s.applications}</td><td className="num">{s.hired}</td></tr>)}</tbody>
          </table></div>
        )}
        <p className="small muted" style={{ margin: 0 }}>Created {fmtDateTime(r.generated_at)}. Contains no ID or bank numbers.</p>
      </div>
    </Modal>
  )
}

const Mini = ({ label, value, note }) => (
  <div className="card card-pad"><div className="stat-label">{label}</div><div className="stat-value" style={{ fontSize: '1.5rem' }}>{value}</div><div className="stat-note">{note}</div></div>
)
