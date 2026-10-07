import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import { useToast, Icon } from '../components/ui.jsx'
import { fmtDateTime, fmtSize } from '../lib.js'

const STATUS = { ok: ['good', 'OK'], warn: ['warning', 'Check'], bad: ['serious', 'Fix'] }
const ACTIONS = [
  ['repair', 'Check & repair database', 'Recreates any missing table or folder. Safe to run any time, e.g. after an update.'],
  ['cleanup', 'Clean up old logs', 'Removes old sign-in attempts, Apply page counters and read alerts older than 90 days.'],
  ['unblock', 'Unlock blocked sign-ins', 'Someone typed a wrong password 5 times and is locked out for 15 minutes? Let them try again now.'],
  ['push_test', 'Send me a test alert', 'Checks phone notifications end to end, on your own devices.'],
]

/** IT support only: health of the install and safe maintenance. Never shows names, CVs or pay. */
export default function System() {
  const d = useData()
  const toast = useToast()
  const [s, setS] = useState(null)
  const [log, setLog] = useState(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    api.get('system').then(setS).catch((e) => setErr(e.message))
    api.get('audit').then((r) => setLog(r.rows)).catch(() => setLog([]))
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (action) => {
    setBusy(action); setErr('')
    try { const r = await api.post('system_action', { action }); toast(r.message); load() }
    catch (e) { setErr(e.message) } finally { setBusy('') }
  }

  const problems = s ? s.checks.filter((c) => c.status !== 'ok').length : 0
  return (
    <>
      <div className="page-head">
        <div><h1>System</h1><p>IT support: health checks and maintenance. Business records stay private to the owner.</p></div>
        <div className="row"><button className="btn" onClick={load}><Icon name="check" />Check again</button></div>
      </div>
      {err && <div className="alert serious" role="alert" style={{ marginBottom: 16 }}><Icon name="alert" /><span className="grow">{err}</span></div>}
      {!s ? <div className="card card-pad muted">Checking the system…</div> : (
        <div className="stack">
          <div className={`alert ${problems ? 'warning' : 'good'}`}>
            <Icon name={problems ? 'alert' : 'check'} />
            <span className="grow"><b>{problems ? `${problems} thing${problems > 1 ? 's' : ''} to look at` : 'Everything looks healthy'}</b>
              {' '}· server time {fmtDateTime(s.about.server_time)} ({s.about.timezone})</span>
          </div>

          <CronCard cron={s.cron} reminders={s.reminders} busy={busy} run={run} />

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h2>Health checks</h2></div>
              <div className="card-body table-wrap">
                <table className="static">
                  <thead><tr><th>Check</th><th>Result</th><th>Status</th></tr></thead>
                  <tbody>
                    {s.checks.map((c) => (
                      <tr key={c.label}>
                        <td className="name-cell"><b>{c.label}</b>{c.status !== 'ok' && c.fix && <span>{c.fix}</span>}</td>
                        <td className="small">{c.value}</td>
                        <td><span className={`badge ${STATUS[c.status][0]}`}>{STATUS[c.status][1]}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="stack">
              <div className="card">
                <div className="card-head"><h2>Maintenance</h2></div>
                <div className="card-body stack" style={{ gap: 12 }}>
                  {ACTIONS.map(([key, label, help]) => (
                    <div key={key} className="spread" style={{ gap: 12, alignItems: 'center' }}>
                      <span className="small muted grow">{help}</span>
                      <button className="btn" disabled={!!busy} onClick={() => run(key)}>{busy === key ? 'Working…' : label}</button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="card">
                <div className="card-head"><h2>Usage</h2></div>
                <div className="card-body">
                  <dl className="kv">
                    <dt>PHP</dt><dd>{s.about.php}</dd>
                    <dt>Database</dt><dd>{s.about.database === 'mysql' ? 'MySQL' : 'SQLite (local test)'} · {fmtSize(s.about.database_size || 0)}</dd>
                    <dt>Stored files</dt><dd>{s.about.files} · {fmtSize(s.about.files_size || 0)}</dd>
                    <dt>Active logins</dt><dd>{s.counts.logins}</dd>
                    <dt>Active stores</dt><dd>{s.counts.stores}</dd>
                    <dt>Records</dt><dd>{s.counts.candidates} candidates · {s.counts.employees} staff · {s.counts.documents} documents</dd>
                    <dt>Phones</dt><dd>{s.counts.phones_with_alerts} with alerts · {s.counts.phones_with_pin} with PIN unlock</dd>
                    <dt>Failed sign-ins (7 days)</dt><dd>{s.security.failed_logins_7d}{s.security.blocked_now ? ` · ${s.security.blocked_now} blocked now` : ''}</dd>
                  </dl>
                  <p className="small muted" style={{ margin: '10px 0 0' }}>Counts only. Names, CVs and pay are private to the owner{d.all.users?.some((u) => u.role === 'payroll') ? ' and payroll' : ''}.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><div><h2>Security log</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Sign-ins, login changes, settings and maintenance. Candidate and staff entries are left out.</p></div></div>
            <div className="card-body table-wrap">
              {!log ? <p className="muted">Loading…</p> : log.length === 0 ? <p className="muted">Nothing yet.</p> : (
                <table className="static">
                  <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
                  <tbody>
                    {log.slice(0, 100).map((r) => (
                      <tr key={r.id}><td className="small">{fmtDateTime(r.created_at)}</td><td>{r.user_name || 'System'}</td><td className="small">{r.detail}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const CRON_STATE = { active: ['good', 'Running'], late: ['warning', 'Late'], never: ['serious', 'Not set up'] }
const payRule = (r) => (r === 'last' ? 'last working day of the month' : `the ${Number(String(r).split(':')[1])}${['th', 'st', 'nd', 'rd'][((n) => (n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10)(Number(String(r).split(':')[1]))]} (earlier if a weekend or holiday)`)

/** Reminders & cron job: is hPanel running api/cron.php, is the script intact, and the exact line to paste. */
function CronCard({ cron, reminders, busy, run }) {
  const toast = useToast()
  if (!cron) return null
  const [tone, label] = CRON_STATE[cron.state]
  const copy = async () => { try { await navigator.clipboard.writeText(cron.command); toast('Command copied') } catch { toast('Select the command and copy it') } }
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Reminders &amp; cron job</h2>
          <p className="small muted" style={{ margin: '2px 0 0' }}>Hostinger runs <code>api/cron.php</code> every {cron.every_minutes} minutes: CV inbox, pay day reminders, month-end report.</p></div>
        <div className="row" style={{ gap: 8 }}>
          <span className={`badge ${tone}`}>{label}</span>
          <button className="btn icon" disabled={!!busy} onClick={() => run('cron_sync')} title="Re-check the cron job and repair the script" aria-label="Re-check the cron job and repair the script">
            <Icon name="sync" style={busy === 'cron_sync' ? { animation: 'spin 1s linear infinite' } : undefined} /></button>
        </div>
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <dl className="kv">
          <dt>Last run</dt><dd>{cron.last_run ? `${fmtDateTime(cron.last_run)} (${cron.minutes_ago} min ago)` : 'Never: the cron job is not set up yet'}</dd>
          {cron.last_result && <><dt>Result</dt><dd className="small">{cron.last_result}</dd></>}
          <dt>Script</dt><dd>{{ ok: 'api/cron.php present and unchanged', changed: 'api/cron.php was changed: press the re-check button', missing: 'api/cron.php is missing: press the re-check button' }[cron.script]}</dd>
          {reminders && <><dt>It will use</dt><dd className="small">Pay day on {payRule(reminders.pay_day_rule)} · reminder {reminders.pay_reminder_days} days before · month-end notice {reminders.report_notice_days} days before · email copies {reminders.notify_email === '1' ? 'on' : 'off'}</dd></>}
          {cron.state !== 'active' && cron.fallback_last_run && <><dt>Safety net</dt><dd className="small">Until the cron job runs, reminders are applied when someone opens the dashboard (last {fmtDateTime(cron.fallback_last_run)}).</dd></>}
        </dl>
        {cron.state !== 'active' && (
          <div className="alert warning"><Icon name="alert" /><span className="grow small">
            <b>Set it up once in Hostinger:</b> hPanel → Advanced → <b>Cron Jobs</b> → Custom → paste the command below → choose <b>every {cron.every_minutes} minutes</b> ({cron.schedule}) → Save. Then press the re-check button.</span></div>
        )}
        <div className="row" style={{ gap: 8, alignItems: 'stretch' }}>
          <code className="grow" style={{ padding: '8px 10px', background: 'var(--muted)', borderRadius: 8, overflowWrap: 'anywhere', fontSize: '.85rem' }}>{cron.command}</code>
          <button className="btn" onClick={copy}><Icon name="copy" />Copy</button>
        </div>
        <div className="spread" style={{ gap: 12 }}>
          <span className="small muted grow">Changed the pay day or reminder settings? Apply them now instead of waiting for the next run.</span>
          <button className="btn primary" disabled={!!busy} onClick={() => run('apply')}>{busy === 'apply' ? 'Applying…' : 'Apply reminders'}</button>
        </div>
      </div>
    </div>
  )
}
