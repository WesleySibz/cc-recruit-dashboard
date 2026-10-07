import { useCallback, useEffect, useState } from 'react'
import { api, isDemo } from '../api.js'
import { useData } from '../App.jsx'
import { rand, PAY_KINDS, BANKS, fmtDate, employeeName, downloadFile } from '../lib.js'
import { Icon, Modal, ConfirmModal, LevelBadge, HelpTip, useToast } from '../components/ui.jsx'

// Pay day: review what everyone gets, add bonuses/incentives/expenses or deductions, then pay
// each person (or everyone) from her own banking with copy buttons, and tick them off.

const kindLabel = (k) => PAY_KINDS.find((x) => x.key === k)?.label ?? k
const thisMonth = () => new Date().toISOString().slice(0, 7)
const shiftMonth = (p, n) => { const [y, m] = p.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const INCENTIVE_IDEAS = ['Employee of the month', 'Sales target reached', 'Perfect attendance', 'Great customer feedback', 'Long service', 'Birthday gift']

export default function PayDay() {
  const d = useData()
  const toast = useToast()
  const [period, setPeriod] = useState(thisMonth())
  const [run, setRun] = useState(null)
  const [err, setErr] = useState('')
  const [adjust, setAdjust] = useState(null)
  const [paying, setPaying] = useState(null)       // { queue: [ids], index }
  const [accounts, setAccounts] = useState(null)   // decrypted for this screen only
  const [unlock, setUnlock] = useState(null)       // pending action needing the password
  const [slip, setSlip] = useState(null)
  const [bulk, setBulk] = useState(false)

  const load = useCallback(() => api.get('payrun', { period }).then(setRun).catch((e) => setErr(e.message)), [period])
  useEffect(() => { setRun(null); load() }, [load])
  useEffect(() => setAccounts(null), [period])

  if (err) return <div className="card card-pad error">{err}</div>
  if (!run) return <div className="muted">Loading pay…</div>

  const people = run.people.filter((p) => d.store === 'all' || String(p.store_id) === d.store)
  const unpaid = people.filter((p) => !p.pay.paid_at && p.pay.total_cents != null)
  const t = people.reduce((a, p) => ({ total: a.total + (p.pay.total_cents || 0), paid: a.paid + (p.pay.paid_at ? p.pay.paid_cents || 0 : 0), n: a.n + (p.pay.paid_at ? 1 : 0) }), { total: 0, paid: 0, n: 0 })
  const payDate = new Date(run.pay_date)
  const daysTo = Math.round((payDate - new Date(new Date().toDateString())) / 864e5)
  const bank = BANKS.find((b) => b.name === run.business_bank)

  const withAccounts = (fn) => (accounts ? fn(accounts) : setUnlock(() => fn))
  const startPay = (ids) => withAccounts(() => setPaying({ queue: ids, index: 0 }))

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Pay day<HelpTip topic="payday" /></h1>
          <p>{run.label} · pay date <b>{payDate.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}</b>
            {daysTo > 0 ? ` (in ${daysTo} day${daysTo > 1 ? 's' : ''})` : daysTo === 0 ? ' (today)' : ''}</p>
        </div>
        <div className="row">
          <button className="btn sm" onClick={() => setPeriod(shiftMonth(period, -1))}>‹ {new Date(shiftMonth(period, -1) + '-01').toLocaleDateString('en-ZA', { month: 'short' })}</button>
          <button className="btn sm" onClick={() => setPeriod(thisMonth())} disabled={period === thisMonth()}>This month</button>
          <button className="btn sm" onClick={() => setPeriod(shiftMonth(period, 1))}>{new Date(shiftMonth(period, 1) + '-01').toLocaleDateString('en-ZA', { month: 'short' })} ›</button>
        </div>
      </div>

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <div className="card card-pad"><div className="stat-label">To pay this month</div><div className="stat-value">{rand(t.total)}</div><div className="stat-note">{people.length} people</div></div>
        <div className="card card-pad"><div className="stat-label">Bonuses & incentives</div><div className="stat-value">{rand(people.reduce((a, p) => a + p.pay.extras_cents, 0))}</div><div className="stat-note">Deductions {rand(people.reduce((a, p) => a + p.pay.deductions_cents, 0))}</div></div>
        <div className="card card-pad"><div className="stat-label">Paid so far</div><div className="stat-value">{t.n} / {people.length}</div>
          <div className="meter" style={{ marginTop: 8 }}><i className="good" style={{ width: `${people.length ? (t.n / people.length) * 100 : 0}%` }} /></div></div>
        <div className="card card-pad"><div className="stat-label">Still to pay</div><div className="stat-value">{rand(t.total - t.paid)}</div><div className="stat-note">{unpaid.length} people</div></div>
      </div>

      <div className="card card-pad pay-actions" style={{ marginBottom: 16 }}>
        <div className="row">
          <button className="btn primary big" disabled={!unpaid.length} onClick={() => startPay(unpaid.map((p) => p.id))}><Icon name="check" />Pay everyone ({unpaid.length})</button>
          {bank?.url && <a className="btn big" href={bank.url} target="_blank" rel="noopener"><Icon name="briefcase" />Open {bank.name} banking</a>}
          <button className="btn" onClick={() => setUnlock(() => async (_a, pw) => {
            const r = await api.post('payrun_export', { period, confirm_password: pw, unpaid_only: 1 })
            downloadFile(r.filename, r.csv); toast('Bank file downloaded'); setBulk(true)
          })}><Icon name="download" />Bank file (bulk payment)</button>
        </div>
        <p className="small muted" style={{ margin: '10px 0 0' }}>
          <b>Pay everyone</b> takes you through each person: copy their details into your banking app, pay, then tick them off.
          Or download the <b>bank file</b> and upload it as a bulk payment if your business banking supports it.
          {!run.business_bank && <> Set your own bank under Settings → Pay day to get a quick link to it here.</>}
        </p>
      </div>

      {run.totals.missing > 0 && <div className="alert warning" style={{ marginBottom: 12 }}><Icon name="alert" /><span className="grow">{run.totals.missing} person(s) have no pay amount yet. Click <b>Review</b> to set it (for hourly staff, enter this month’s hours).</span></div>}

      <div className="pay-list">
        {people.map((p) => {
          const missingBank = !p.account_last4
          return (
            <div key={p.id} className={`card pay-card ${p.pay.paid_at ? 'paid' : ''}`}>
              <div className="pay-who">
                <b>{employeeName(p)}</b>
                <span className="small muted">{p.position || '—'} · {d.storeName(p.store_id)}</span>
                <span className="small muted">{p.bank_name || 'No bank'}{p.account_last4 ? ` ••••${p.account_last4}` : ''}</span>
              </div>
              <div className="pay-sum">
                <span className="small muted">Base {p.pay.base_cents == null ? '—' : rand(p.pay.base_cents)}{p.pay_type === 'hourly' && p.pay.hours != null ? ` (${p.pay.hours} h)` : ''}</span>
                <div className="row" style={{ gap: 4 }}>
                  {p.pay.items.map((it) => <span key={it.id} className={`badge ${(PAY_KINDS.find((k) => k.key === it.kind)?.sign ?? 1) > 0 ? 'good' : 'serious'}`} title={it.label}>
                    {(PAY_KINDS.find((k) => k.key === it.kind)?.sign ?? 1) > 0 ? '+' : '−'}{rand(it.amount_cents)} {kindLabel(it.kind)}</span>)}
                </div>
              </div>
              <div className="pay-total">
                <span className="small muted">To pay</span>
                <b>{p.pay.total_cents == null ? '—' : rand(p.pay.total_cents)}</b>
              </div>
              <div className="pay-btns">
                {p.pay.paid_at ? (
                  <>
                    <LevelBadge level="good">Paid {fmtDate(p.pay.paid_at)}{p.pay.reference ? ` · ${p.pay.reference}` : ''}</LevelBadge>
                    <button className="btn sm ghost" onClick={() => setSlip(p)}>Pay summary</button>
                    <button className="btn sm ghost" onClick={async () => { await api.post('payrun_mark', { period, employee_id: p.id, paid: false }); load() }}>Undo</button>
                  </>
                ) : (
                  <>
                    <button className="btn sm" onClick={() => setAdjust(p)}>Review</button>
                    <button className="btn sm primary" disabled={p.pay.total_cents == null || missingBank} title={missingBank ? 'Add bank details on their employee page first' : ''} onClick={() => startPay([p.id])}>Pay</button>
                  </>
                )}
              </div>
              {missingBank && !p.pay.paid_at && <a className="small" href={`#/employees/${p.id}`} style={{ gridColumn: '1 / -1' }}>Add bank details →</a>}
            </div>
          )
        })}
        {people.length === 0 && <div className="card card-pad empty">No employees on the payroll for this month. Add pay details on each employee’s page.</div>}
      </div>

      {adjust && <AdjustModal period={period} p={run.people.find((x) => x.id === adjust.id)} onClose={() => setAdjust(null)} onChanged={load} />}
      {paying && accounts && (
        <PayWizard period={period} run={run} people={paying.queue.map((id) => run.people.find((x) => x.id === id)).filter(Boolean)} accounts={accounts} bank={bank}
          onClose={() => { setPaying(null); load() }} />
      )}
      {unlock && (
        <ConfirmModal title="Your password, please" confirmLabel="Continue" needPassword onClose={() => setUnlock(null)}
          onConfirm={async (pw) => {
            const fn = unlock
            const r = await api.post('payrun_bank', { period, confirm_password: pw })
            setAccounts(r.accounts); setUnlock(null); await fn(r.accounts, pw)
          }}>
          <p style={{ margin: 0 }}>Bank account numbers are locked. Enter your password to show them on this screen. They stay hidden everywhere else.</p>
        </ConfirmModal>
      )}
      {bulk && (
        <ConfirmModal title="Did the bulk payment go through?" confirmLabel="Yes, mark everyone as paid" onClose={() => setBulk(false)}
          onConfirm={async () => { await api.post('payrun_mark', { period, employee_ids: unpaid.map((p) => p.id), paid: true, reference: 'Bulk payment' }); setBulk(false); load(); toast('Everyone marked as paid') }}>
          <p style={{ margin: 0 }}>Upload the file in your business banking and approve it. Then come back and mark the {unpaid.length} people as paid. You can also tick them off one by one.</p>
        </ConfirmModal>
      )}
      {slip && <PaySlip p={slip} run={run} onClose={() => setSlip(null)} />}
    </>
  )
}

function AdjustModal({ period, p, onClose, onChanged }) {
  const toast = useToast()
  const [line, setLine] = useState(p.pay)
  const [base, setBase] = useState(p.pay.base_override ? (p.pay.base_cents / 100).toFixed(2) : '')
  const [hours, setHours] = useState(p.pay.hours ?? '')
  const [kind, setKind] = useState('bonus')
  const [amount, setAmount] = useState('')
  const [label, setLabel] = useState('')
  const [consent, setConsent] = useState('')
  const [err, setErr] = useState('')
  const k = PAY_KINDS.find((x) => x.key === kind)
  const saveBase = async () => {
    setErr('')
    try { setLine((await api.post('payrun_base', { period, employee_id: p.id, base, hours })).pay); onChanged(); toast('Updated') } catch (e) { setErr(e.message) }
  }
  const addItem = async () => {
    setErr('')
    try {
      setLine((await api.post('pay_item_save', { period, employee_id: p.id, kind, amount, label, consent_note: consent })).pay)
      setAmount(''); setLabel(''); setConsent(''); onChanged()
    } catch (e) { setErr(e.message) }
  }
  const remove = async (id) => {
    const it = line.items.find((x) => x.id === id)
    setLine((await api.post('pay_item_delete', { id })).pay); onChanged()
    toast(`${kindLabel(it.kind)} removed`, { action: { label: 'Undo', onClick: async () => {
      setLine((await api.post('pay_item_save', { period, employee_id: p.id, kind: it.kind, label: it.label, amount: it.amount_cents / 100, consent_note: it.consent_note })).pay); onChanged()
    } } })
  }
  return (
    <Modal title={`Review pay: ${employeeName(p)}`} onClose={onClose}
      footer={<><span className="small" style={{ marginRight: 'auto' }}>To pay: <b style={{ fontSize: '1.1rem' }}>{rand(line.total_cents)}</b></span><button className="btn primary" onClick={onClose}>Done</button></>}>
      <div className="form-grid">
        <div className="field"><span>Normal pay</span>
          <span className="small muted">{p.pay_rate ? `${rand(p.pay_rate * 100)} ${p.pay_type === 'hourly' ? 'per hour' : p.pay_type === 'weekly' ? 'per week' : 'per month'}` : 'Not set: add it on their employee page'}</span></div>
        {p.pay_type === 'hourly'
          ? <label className="field">Hours worked this month<input type="number" min="0" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} onBlur={saveBase} /></label>
          : <label className="field">Different amount this month? <span className="hint">e.g. started mid-month. Leave blank for normal pay</span>
              <input type="number" min="0" step="0.01" value={base} onChange={(e) => setBase(e.target.value)} onBlur={saveBase} placeholder={p.pay_rate ? String(p.pay_rate) : ''} /></label>}
      </div>

      <div>
        <h3 style={{ marginBottom: 8 }}>Extras and deductions this month</h3>
        {line.items.length === 0 && <p className="small muted" style={{ margin: 0 }}>None yet.</p>}
        {line.items.map((it) => (
          <div key={it.id} className="spread pay-item">
            <span>{(PAY_KINDS.find((x) => x.key === it.kind)?.sign ?? 1) > 0 ? '+' : '−'} <b>{rand(it.amount_cents)}</b> {kindLabel(it.kind)}{it.label ? `: ${it.label}` : ''}
              {it.consent_note && <span className="small muted"> · {it.consent_note}</span>}</span>
            <button className="btn sm ghost danger" onClick={() => remove(it.id)}>Remove</button>
          </div>
        ))}
      </div>

      <div className="help-box stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 6 }}>
          {PAY_KINDS.map((x) => <button key={x.key} type="button" className={`btn sm ${kind === x.key ? 'primary' : ''}`} onClick={() => setKind(x.key)}>{x.sign > 0 ? '+' : '−'} {x.label}</button>)}
        </div>
        {kind === 'incentive' && <div className="row" style={{ gap: 6 }}>{INCENTIVE_IDEAS.map((x) => <button key={x} type="button" className="btn sm ghost" onClick={() => setLabel(x)}>{x}</button>)}</div>}
        <div className="form-grid">
          <label className="field">Amount (R)<input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="field">What for<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={kind === 'expense' ? 'e.g. Taxi fare to Southgate' : kind === 'overtime' ? 'e.g. 6 hours, stock take' : ''} /></label>
          {k.sign < 0 && !k.byLaw && (
            <label className="field full">Employee’s written agreement <span className="hint">The law (BCEA section 34) only allows deductions the employee agreed to in writing, or that the law requires</span>
              <input value={consent} onChange={(e) => setConsent(e.target.value)} placeholder="e.g. Signed advance agreement, 3 October" /></label>
          )}
          {k.byLaw && <p className="small muted full" style={{ margin: 0 }}>Use the amount your accountant or payroll calculator gives you. This dashboard doesn’t calculate tax.</p>}
        </div>
        <button className="btn primary" style={{ justifySelf: 'start' }} onClick={addItem}><Icon name="plus" />Add {k.label.toLowerCase()}</button>
      </div>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}

function CopyRow({ label, value, big }) {
  const toast = useToast()
  return (
    <div className={`copy-row ${big ? 'big' : ''}`}>
      <span className="small muted">{label}</span>
      <b className={label.includes('Account') || label.includes('Branch') ? 'mono' : ''}>{value || '—'}</b>
      {value && <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(String(value)); toast(`${label} copied`) }}><Icon name="copy" />Copy</button>}
    </div>
  )
}

function PayWizard({ period, run, people, accounts, bank, onClose }) {
  const toast = useToast()
  const [i, setI] = useState(0)
  const [ref, setRef] = useState('')
  const [done, setDone] = useState([])
  const p = people[i]
  const reference = `Salary ${new Date(period + '-01').toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' })}`
  const next = () => { setRef(''); setI(i + 1) }
  const markPaid = async () => {
    await api.post('payrun_mark', { period, employee_id: p.id, paid: true, reference: ref })
    const who = p
    setDone([...done, who.id]); next()
    toast(`${who.first_name} marked as paid`, { action: { label: 'Undo', onClick: async () => {
      await api.post('payrun_mark', { period, employee_id: who.id, paid: false }); setDone((x) => x.filter((id) => id !== who.id))
    } } })
  }
  return (
    <Modal title={p ? `Pay ${i + 1} of ${people.length}` : 'All done'} onClose={onClose}
      footer={p ? <><button className="btn" onClick={next}>Skip for now</button><button className="btn primary big" onClick={markPaid}><Icon name="check" />I’ve paid {p.first_name}</button></>
        : <button className="btn primary" onClick={onClose}>Close</button>}>
      {p ? (
        <>
          <div className="pay-progress"><i style={{ width: `${(i / people.length) * 100}%` }} /></div>
          <h2 style={{ margin: 0 }}>{employeeName(p)}</h2>
          <p className="small muted" style={{ margin: 0 }}>{p.position} · {p.pay.items.length ? p.pay.items.map((it) => `${kindLabel(it.kind)} ${rand(it.amount_cents)}`).join(', ') : 'Normal pay'}</p>
          <div className="copy-list">
            <CopyRow label="Amount" value={(p.pay.total_cents / 100).toFixed(2)} big />
            <CopyRow label="Account holder" value={p.account_holder || employeeName(p)} />
            <CopyRow label="Bank" value={p.bank_name} />
            <CopyRow label="Branch code" value={p.branch_code} />
            <CopyRow label="Account number" value={accounts[p.id]} />
            <CopyRow label="Account type" value={p.account_type} />
            <CopyRow label="Their reference" value={reference} />
          </div>
          {bank?.url && <a className="btn" href={bank.url} target="_blank" rel="noopener"><Icon name="briefcase" />Open {bank.name} banking</a>}
          <label className="field">Payment reference from your bank (optional)<input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Helps if anyone asks later" /></label>
        </>
      ) : (
        <div className="alert good"><Icon name="check" /><span className="grow">{done.length} of {people.length} people marked as paid. {done.length < people.length ? 'The ones you skipped are still on the list.' : 'Everyone is paid. Well done!'}</span></div>
      )}
      {isDemo() && <p className="small muted" style={{ margin: 0 }}>Demo: the account numbers are made up.</p>}
    </Modal>
  )
}

function PaySlip({ p, run, onClose }) {
  const d = useData()
  return (
    <Modal title="Pay summary" onClose={onClose} footer={<><button className="btn" onClick={() => window.print()}><Icon name="download" />Print / save as PDF</button><button className="btn primary" onClick={onClose}>Close</button></>}>
      <div className="payslip print-area">
        <div className="spread"><div><b>{d.storeName(p.store_id) ? `Cash Converters ${d.storeName(p.store_id)}` : ''}</b><div className="small muted">Pay summary · {run.label}</div></div>
          <div className="small" style={{ textAlign: 'right' }}>Paid {fmtDate(p.pay.paid_at)}<br />{p.pay.reference}</div></div>
        <dl className="kv" style={{ marginTop: 12 }}>
          <dt>Employee</dt><dd>{employeeName(p)}{p.employee_no ? ` (#${p.employee_no})` : ''}</dd>
          <dt>Position</dt><dd>{p.position || '—'}</dd>
          <dt>Paid into</dt><dd>{p.bank_name} ••••{p.account_last4}</dd>
        </dl>
        <table className="static keep-table" style={{ marginTop: 12 }}><tbody>
          <tr><td>Base pay{p.pay.hours != null ? ` (${p.pay.hours} hours)` : ''}</td><td className="num">{rand(p.pay.base_cents)}</td></tr>
          {p.pay.items.map((it) => <tr key={it.id}><td>{kindLabel(it.kind)}{it.label ? `: ${it.label}` : ''}</td><td className="num">{(PAY_KINDS.find((x) => x.key === it.kind)?.sign ?? 1) > 0 ? '' : '−'}{rand(it.amount_cents)}</td></tr>)}
          <tr><td><b>Total paid</b></td><td className="num"><b>{rand(p.pay.paid_cents ?? p.pay.total_cents)}</b></td></tr>
        </tbody></table>
        <p className="small muted" style={{ marginTop: 12 }}>Every employee must get a written pay statement on pay day (BCEA s33). Give them this summary, or the payslip from your payroll or accountant if PAYE/UIF are worked out there.</p>
      </div>
    </Modal>
  )
}
