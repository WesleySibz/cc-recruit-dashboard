import { useState } from 'react'
import { api, isDemo } from '../api.js'
import { BANKS, rand } from '../lib.js'
import { Icon, Modal, ConfirmModal, useToast } from './ui.jsx'

/** Owner-only card on the employee page: pay rate and bank details (account number encrypted on the server). */
export default function PayDetails({ e, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [reveal, setReveal] = useState(null)
  const [asking, setAsking] = useState(false)
  return (
    <div className="card">
      <div className="card-head"><h2>Pay &amp; bank details</h2><button className="btn sm" onClick={() => setEditing(true)}>{e.pay_rate || e.account_last4 ? 'Edit' : 'Add'}</button></div>
      <div className="card-body">
        <dl className="kv">
          <dt>Pay</dt><dd>{e.pay_rate ? `${rand(e.pay_rate * 100)} ${e.pay_type === 'hourly' ? 'per hour' : e.pay_type === 'weekly' ? 'per week' : 'per month'}` : '—'}</dd>
          <dt>Bank</dt><dd>{e.bank_name || '—'}</dd>
          <dt>Account</dt><dd className="mono">{reveal ?? (e.account_last4 ? `•••• ${e.account_last4}` : '—')}
            {e.account_last4 && reveal == null && <button className="btn ghost sm" onClick={() => setAsking(true)}>Show</button>}</dd>
          <dt>Branch code</dt><dd className="mono">{e.branch_code || '—'}</dd>
          <dt>Account holder</dt><dd>{e.account_holder || '—'}</dd>
        </dl>
        <p className="small muted" style={{ margin: '10px 0 0' }}>Only you can see this. The account number is stored encrypted, and showing it is recorded in the audit log.</p>
      </div>
      {editing && <PayForm e={e} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setReveal(null); onSaved() }} />}
      {asking && (
        <ConfirmModal title="Show account number" confirmLabel="Show" needPassword onClose={() => setAsking(false)}
          onConfirm={async (pw) => { const r = await api.post('employee_bank_reveal', { id: e.id, confirm_password: pw }); setReveal(r.account_no || '—'); setAsking(false) }}>
          <p style={{ margin: 0 }}>Enter your password to see the full account number.</p>
        </ConfirmModal>
      )}
    </div>
  )
}

function PayForm({ e, onClose, onSaved }) {
  const toast = useToast()
  const [f, setF] = useState({
    pay_type: e.pay_type || 'monthly', pay_rate: e.pay_rate ?? '', bank_name: e.bank_name || '', account_holder: e.account_holder || `${e.first_name} ${e.last_name}`,
    account_no: '', branch_code: e.branch_code || '', account_type: e.account_type || 'savings',
  })
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const set = (k) => (x) => setF({ ...f, [k]: x.target.value })
  const pickBank = (name) => { const b = BANKS.find((x) => x.name === name); setF({ ...f, bank_name: name, branch_code: b?.branch || f.branch_code }) }
  const save = async () => {
    setErr('')
    try { await api.post('employee_pay_save', { ...f, id: e.id, confirm_password: pw }); toast('Pay details saved'); onSaved() } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title={`Pay & bank: ${e.first_name} ${e.last_name}`} onClose={onClose}
      footer={<><input type="password" placeholder="Your password, to save" value={pw} onChange={(x) => setPw(x.target.value)} style={{ maxWidth: 220 }} autoComplete="current-password" />
        <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!pw && !isDemo()} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <label className="field">How they are paid
          <select value={f.pay_type} onChange={set('pay_type')}><option value="monthly">Monthly salary</option><option value="weekly">Weekly wage</option><option value="hourly">Per hour</option></select>
        </label>
        <label className="field">{f.pay_type === 'hourly' ? 'Rate per hour (R)' : f.pay_type === 'weekly' ? 'Pay per week (R)' : 'Pay per month (R)'}
          <input type="number" min="0" value={f.pay_rate} onChange={set('pay_rate')} /></label>
        <label className="field">Their bank
          <select value={BANKS.some((b) => b.name === f.bank_name) ? f.bank_name : f.bank_name ? 'Other' : ''} onChange={(x) => pickBank(x.target.value)}>
            <option value="">Choose…</option>{BANKS.map((b) => <option key={b.name}>{b.name}</option>)}
          </select>
        </label>
        <label className="field">Branch code <span className="hint">Filled in for you with the bank’s universal code. Check it with them</span>
          <input inputMode="numeric" value={f.branch_code} onChange={set('branch_code')} /></label>
        <label className="field">Account number <span className="hint">{e.account_last4 ? `Saved, ending ${e.account_last4}. Leave blank to keep it` : 'Digits only'}</span>
          <input inputMode="numeric" value={f.account_no} onChange={set('account_no')} autoComplete="off" /></label>
        <label className="field">Account type
          <select value={f.account_type} onChange={set('account_type')}><option value="savings">Savings</option><option value="cheque">Cheque / current</option><option value="transmission">Transmission</option></select>
        </label>
        <label className="field full">Account holder name<input value={f.account_holder} onChange={set('account_holder')} /></label>
      </div>
      <p className="small muted" style={{ margin: 0 }}><Icon name="shield" width="14" height="14" /> Ask the employee for a bank confirmation letter or stamped statement before you first pay them. It protects you both against payment fraud.</p>
      {err && <div className="error" role="alert">{err}</div>}
    </Modal>
  )
}
