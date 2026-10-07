import { useEffect, useState } from 'react'
import { api, isDemo } from '../api.js'
import { useData } from '../App.jsx'
import { fmtDateTime } from '../lib.js'
import { Icon, LevelBadge, HelpTip, useToast } from './ui.jsx'

/** Owner-only: connect the mailbox that receives CVs (Gmail via an app password, or any IMAP mailbox). */
export default function InboxSettings() {
  const d = useData()
  const toast = useToast()
  const [st, setSt] = useState(null)
  const [f, setF] = useState(null)
  const [pw, setPw] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [test, setTest] = useState(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')

  const load = () => api.get('inbox_status').then((r) => { setSt(r); setF({ ...r.settings, inbox_pass: '' }) }).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  if (!f) return <div className="card card-pad muted">{err || 'Loading mailbox settings…'}</div>
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '0') : e.target.value })

  const save = async () => {
    setErr(''); setBusy('save')
    try { await api.post('inbox_settings_save', { ...f, confirm_password: pw }); setPw(''); await load(); await d.reload(); toast('Mailbox settings saved') }
    catch (e) { setErr(e.message) } finally { setBusy('') }
  }
  const runTest = async () => { setBusy('test'); setTest(null); try { setTest(await api.get('inbox_test')) } finally { setBusy('') } }
  const checkNow = async () => {
    setBusy('run')
    try {
      const { result } = await api.post('inbox_run')
      toast(result.errors.length ? result.errors[0] : `${result.imported} new candidate(s), ${result.updated} updated`)
      await load(); await d.reload()
    } finally { setBusy('') }
  }
  const last = st.settings.inbox_last_result

  return (
    <div className="card" id="inbox">
      <div className="card-head">
        <div><h2><Icon name="mail" width="18" height="18" style={{ verticalAlign: '-3px', marginRight: 6 }} />CV inbox: collect CVs from email<HelpTip topic="inbox" /></h2>
          <p className="small muted" style={{ margin: '2px 0 0' }}>Emailed CVs become candidates automatically, with a first review. The email then leaves the inbox.</p></div>
        {f.inbox_enabled === '1' ? <LevelBadge level="good">On</LevelBadge> : <span className="badge">Off</span>}
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <details className="help-box" open={!st.settings.has_password}>
          <summary><b>One-time Gmail setup (about 5 minutes, free)</b></summary>
          <ol className="small">
            <li>On her Google account, turn on <b>2-Step Verification</b> (myaccount.google.com → Security).</li>
            <li>Open <b>myaccount.google.com/apppasswords</b>, type the name “Recruitment Desk” and click <b>Create</b>.</li>
            <li>Copy the 16-letter password into <b>App password</b> below. Her normal Gmail password is never used or stored.</li>
            <li>Click <b>Save</b>, then <b>Test connection</b>.</li>
            <li>To stop access at any time, delete that app password in Google. Nothing else changes.</li>
          </ol>
          <p className="small muted" style={{ margin: 0 }}>The app password is stored encrypted on your Hostinger server. It is used only to read emails with CV attachments, move them, and (optionally) send a POPIA acknowledgement.</p>
        </details>

        <div className="form-grid">
          <label className="check-line full"><input type="checkbox" checked={f.inbox_enabled === '1'} onChange={set('inbox_enabled')} />
            <span><b>Check this mailbox automatically</b>: every 15 minutes once the Hostinger cron job is set up (see README), or whenever you press <b>Check now</b>.</span></label>
          <label className="field">Gmail address<input type="email" value={f.inbox_user} onChange={set('inbox_user')} placeholder="owner@gmail.com" autoComplete="off" /></label>
          <label className="field">App password <span className="hint">{st.settings.has_password ? 'Saved (leave blank to keep)' : '16 letters from Google'}</span>
            <input type="password" value={f.inbox_pass} onChange={set('inbox_pass')} placeholder={st.settings.has_password ? '•••• •••• •••• ••••' : 'abcd efgh ijkl mnop'} autoComplete="new-password" />
          </label>
          <label className="field">Which emails count as CVs
            <select value={f.inbox_match} onChange={set('inbox_match')}>
              <option value="keywords">PDF/Word attachment + words like CV, application, vacancy</option>
              <option value="all">Every email with a PDF/Word attachment (use for a mailbox only for CVs)</option>
            </select>
          </label>
          <label className="field">After importing, the email…
            <select value={f.inbox_after} onChange={set('inbox_after')}>
              <option value="bin">Goes to Bin (Gmail keeps it 30 days, then deletes it)</option>
              <option value="label">Moves to a “{f.inbox_label}” label (out of the inbox)</option>
              <option value="keep">Stays in the inbox</option>
            </select>
          </label>
          <label className="field">File CVs under this store when the email doesn’t say
            <select value={f.inbox_store} onChange={set('inbox_store')}>
              <option value="">First active store</option>
              {d.activeStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="check-line" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.inbox_ack === '1'} onChange={set('inbox_ack')} />
            <span>Reply to each applicant: “CV received”, with the POPIA notice</span></label>
        </div>

        <button type="button" className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setAdvanced(!advanced)}>{advanced ? 'Hide' : 'Show'} advanced (non-Gmail mailboxes)</button>
        {advanced && (
          <div className="form-grid">
            <label className="field">IMAP server<input value={f.inbox_host} onChange={set('inbox_host')} /></label>
            <label className="field">Port<input type="number" value={f.inbox_port} onChange={set('inbox_port')} /></label>
            <label className="field">Security<select value={f.inbox_secure} onChange={set('inbox_secure')}><option value="ssl">SSL/TLS (recommended)</option><option value="none">None (testing only)</option></select></label>
            <label className="field">Folder to check<input value={f.inbox_folder} onChange={set('inbox_folder')} /></label>
            <label className="field">Look back (days)<input type="number" min="1" max="365" value={f.inbox_days} onChange={set('inbox_days')} /></label>
            <label className="field">Label name<input value={f.inbox_label} onChange={set('inbox_label')} /></label>
            <label className="field">SMTP server (for replies)<input value={f.smtp_host} onChange={set('smtp_host')} /></label>
            <label className="field">SMTP port<input type="number" value={f.smtp_port} onChange={set('smtp_port')} /></label>
          </div>
        )}

        <div className="row">
          <input type="password" placeholder="Your dashboard password, to save" value={pw} onChange={(e) => setPw(e.target.value)} style={{ maxWidth: 280 }} autoComplete="current-password" />
          <button className="btn primary" disabled={busy !== '' || (!pw && !isDemo())} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
          <button className="btn" disabled={busy !== '' || !st.settings.has_password} onClick={runTest}>{busy === 'test' ? 'Testing…' : 'Test connection'}</button>
          <button className="btn" disabled={busy !== '' || !st.settings.has_password} onClick={checkNow}>{busy === 'run' ? 'Checking…' : 'Check now'}</button>
        </div>
        {err && <div className="error" role="alert">{err}</div>}
        {test && (test.ok
          ? <div className="alert good"><Icon name="check" /><span className="grow">Connected{test.gmail ? ' to Gmail' : ''}. {test.folders.length} folders found{test.trash ? `; imported emails will go to “${test.trash}”` : ''}.</span></div>
          : <div className="alert critical"><Icon name="alert" /><span className="grow">{test.error}</span></div>)}

        <div>
          <h3 style={{ marginBottom: 6 }}>Recent activity</h3>
          <p className="small muted" style={{ margin: '0 0 8px' }}>
            Last checked: {st.settings.inbox_last_run ? fmtDateTime(st.settings.inbox_last_run) : 'never'}
            {last ? ` · ${last.imported} new, ${last.updated} updated, ${last.skipped} skipped${last.errors?.length ? ` · ${last.errors[0]}` : ''}` : ''}
          </p>
          {st.items.length === 0 ? <div className="empty small">Nothing imported yet.</div> : (
            <div className="table-wrap"><table className="static">
              <thead><tr><th>Received</th><th>From</th><th>Subject</th><th>Result</th></tr></thead>
              <tbody>{st.items.slice(0, 12).map((it) => (
                <tr key={it.id}>
                  <td className="small nowrap">{fmtDateTime(it.received_at || it.created_at)}</td>
                  <td className="small">{it.from_email || '—'}</td>
                  <td className="small">{it.subject || '—'}</td>
                  <td className="small">{it.status === 'imported'
                    ? <a href={`#/candidates/${it.candidate_id}`}>Candidate</a>
                    : <span className="muted">Skipped: {it.error || 'not a CV'}</span>}
                    {it.status === 'imported' && <span className="muted"> · email {it.mail_state === 'bin' ? 'in Bin' : it.mail_state === 'label' ? 'labelled' : 'in inbox'}</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </div>
    </div>
  )
}
