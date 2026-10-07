// Demo mode: an in-browser stand-in for the PHP API with fictional sample data,
// so the dashboard can be shown before it is hosted. Never put real CVs in demo mode.
// Mirrors the API's rules (validation, store archive/delete limits, last-owner guard) so
// the demo behaves like the real thing.
import { nowSql, CLOSED_STAGES, ROLE_PERMS, ROLE_ORDER } from './lib.js'

const KEY = 'cc-recruit-demo-v7'

function luhnDigit(twelve) {
  let sum = 0
  for (let i = 0; i < 12; i++) {
    let d = +twelve[11 - i]
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return String((10 - (sum % 10)) % 10)
}
const saId = (twelve) => twelve + luhnDigit(twelve)
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 19).replace('T', ' ')

// Small deterministic random so every reset produces the same sample history.
function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646 }

function seed() {
  const stores = [
    { id: 1, slug: 'greenstone', name: 'Cash Converters Greenstone', phone: '011 452 3015', email: 'greenstone.online@cashconverters.co.za', address: 'Greenstone, Edenvale', active: 1 },
    { id: 2, slug: 'southgate', name: 'Cash Converters Southgate', phone: '011 942 1240', email: 'southgate.online@cashconverters.co.za', address: 'Southgate, Johannesburg', active: 1 },
    { id: 3, slug: 'elgin', name: 'Cash Converters Elgin', phone: '', email: '', address: '', active: 1 },
  ]
  const vac = (id, store_id, title, type, status, close, desc, salary, start, end, weekends, created, licence = '') =>
    ({ id, store_id, title, employment_type: type, status, closing_date: daysAgo(close).slice(0, 10), description: desc, salary, shift_start: start, shift_end: end, weekends, licence_required: licence, created_at: daysAgo(created) })
  const vacancies = [
    vac(1, 1, 'Sales Assistant', 'Full-time', 'open', -14, 'Front-of-store sales, customer service, merchandising.', 5500, '08:30', '18:30', 1, 20),
    vac(2, 1, 'Buyer / Valuator', 'Full-time', 'open', -7, 'Assess and value goods brought in to sell. Handles cash.', 7500, '08:00', '17:00', 1, 25),
    vac(3, 2, 'Cashier', 'Full-time', 'open', -21, 'Till operation, cash-ups, loans counter support.', 5200, '07:00', '19:00', 1, 10),
    vac(4, 3, 'Store Manager', 'Full-time', 'open', -30, 'Run daily operations, staff, stock and compliance. Bank runs.', 16000, '08:00', '17:30', 1, 5, 'B'),
    vac(5, 2, 'Weekend Sales Assistant', 'Part-time', 'closed', 60, 'Saturday and Sunday shifts.', 2800, '08:30', '15:00', 1, 90),
    vac(6, 1, 'Sales Assistant (2025 intake)', 'Full-time', 'closed', 200, 'Front-of-store sales.', 5300, '08:30', '17:00', 1, 330),
  ]
  // [first, last, store, vacancy, stage, source, id12, daysAgoApplied, daysSinceTouch, transport, area, minutes, cost, lateOk]
  const people = [
    ['Thandiwe', 'Mokoena', 1, 1, 'interview', 'Walk-in CV drop-off', '980315012308', 4, 3, 'minibus_taxi', 'Tembisa', 55, 1100, 'needs_transport'],
    ['Sipho', 'Ndlovu', 1, 2, 'verification', 'Staff referral', '910722543208', 6, 2, 'own_car', 'Kempton Park', 25, 1800, 'yes'],
    ['Lerato', 'Dlamini', 2, 3, 'screening', 'Facebook', '010503045608', 2, 1, 'minibus_taxi', 'Soweto (Protea Glen)', 70, 1350, 'no'],
    ['Johan', 'van der Merwe', 3, 4, 'offer', 'PNet', '841112567808', 18, 1, 'own_car', 'Grabouw', 15, 900, 'yes'],
    ['Ayesha', 'Patel', 1, 1, 'applied', 'Cash Converters careers page', '990822078908', 1, 0, '', '', null, null, ''],
    ['Kagiso', 'Molefe', 2, 3, 'interview', 'Indeed', '960607654308', 5, 2, 'train', 'Naledi', 95, 900, 'needs_transport'],
    ['Nomvula', 'Khumalo', 3, 4, 'screening', 'Recruitment agency', '880228432108', 3, 0, 'lift_club', 'Villiersdorp', 40, 1500, 'yes'],
    ['Tendai', 'Moyo', 2, 3, 'applied', 'WhatsApp', '', 2, 0, 'walk', 'Southgate area', 20, 0, 'yes'],
    ['Pieter', 'Botha', 1, 2, 'rejected', 'Emailed to store', '931201511108', 400, 380, 'own_car', 'Edenvale', 10, 1200, 'yes'],
    ['Zanele', 'Mthembu', 2, 5, 'hired', 'Walk-in CV drop-off', '000214022208', 70, 50, 'bus', 'Eldorado Park', 35, 700, 'yes'],
    ['Bongani', 'Zulu', 1, 1, 'withdrawn', 'Careers24', '950131533308', 30, 20, 'minibus_taxi', 'Thokoza', 85, 1600, 'no'],
    ['Refilwe', 'Sithole', 3, 4, 'interview', 'Staff referral', '900101444408', 8, 0, 'own_car', 'Somerset West', 50, 2500, 'yes'],
    ['Lindiwe', 'Mokoena', 1, 1, 'applied', 'Walk-in CV drop-off', '980315012308', 0, 0, 'minibus_taxi', 'Tembisa', 55, 1100, ''],
  ]
  const candidates = people.map(([fn, ln, store, vacId, stage, source, idn, age, touch, transport, area, mins, cost, late], i) => {
    const id = i + 1
    return {
      id, store_id: store, vacancy_id: vacId, first_name: fn, last_name: ln,
      email: `${fn}.${ln}`.toLowerCase().replace(/\s/g, '') + '@example.com',
      phone: `07${2 + (i % 7)} ${100 + i * 37} ${1000 + i * 211}`.slice(0, 13),
      id_type: idn ? 'sa_id' : 'passport',
      id_number: idn ? (id === 7 ? idn + '9' : saId(idn)) : 'FN4471932',
      nationality: idn ? 'South African' : 'Zimbabwean',
      stage, source, source_detail: source === 'Staff referral' ? 'Referred by store staff' : '',
      consent_given: id === 8 ? 0 : 1, consent_method: id === 8 ? '' : 'Signed paper form', consent_date: id === 8 ? null : daysAgo(age).slice(0, 10),
      rating: [4, 5, 3, 5, 0, 4, 3, 0, 2, 4, 3, 4, 0][i], summary: '', purged: 0,
      home_area: area, transport, commute_minutes: mins, transport_cost: cost, late_shift_ok: late,
      licence: transport === 'own_car' ? 'B' : 'none', availability: id === 10 ? 'weekends' : 'full_time', other_stores: id === 1 ? '2' : '',
      created_at: daysAgo(age), updated_at: daysAgo(touch), stage_changed_at: daysAgo(touch),
      hired_at: stage === 'hired' ? daysAgo(touch) : null, closed_at: CLOSED_STAGES.includes(stage) ? daysAgo(touch) : null,
      close_reason: stage === 'rejected' ? 'Less experience than other candidates' : stage === 'withdrawn' ? 'Took another job' : '',
    }
  })
  candidates[12].id_number = candidates[0].id_number // deliberate duplicate ID to show the fraud check
  const inAYear = new Date(); inAYear.setMonth(inAYear.getMonth() + 10)
  Object.assign(candidates[10], { possible_hire: 1, pool_consent: 1, pool_until: inAYear.toISOString().slice(0, 10), pool_note: 'Took another job but keen to come back. Strong sales.' })
  Object.assign(candidates[5], { possible_hire: 1, pool_consent: 0, pool_until: inAYear.toISOString().slice(0, 10), pool_note: 'Good cashier. Would suit Greenstone too.', other_stores: '1' })
  candidates[12].phone = candidates[0].phone

  // A year of anonymous-looking history so Reports has trends to show.
  const r = rng(42)
  const names = ['Ntombi', 'Mpho', 'Musa', 'Anele', 'Karabo', 'Lwazi', 'Palesa', 'Themba', 'Ruan', 'Fatima', 'Neo', 'Sibusiso', 'Busi', 'Kyle', 'Precious', 'Vusi']
  const surnames = ['Nkosi', 'Mahlangu', 'Naidoo', 'Smith', 'Mabena', 'Radebe', 'Pillay', 'Shabalala', 'Coetzee', 'Maseko']
  const sources = ['Walk-in CV drop-off', 'Walk-in CV drop-off', 'Staff referral', 'Facebook', 'Indeed', 'PNet', 'WhatsApp', 'Cash Converters careers page', 'Careers24']
  const modes = ['minibus_taxi', 'minibus_taxi', 'minibus_taxi', 'own_car', 'bus', 'train', 'walk', 'lift_club']
  const reasons = ['Less experience than other candidates', 'Does not meet the minimum requirements', 'Did not attend the interview', 'Failed a verification check', 'Not available for the required hours', 'Role filled by another candidate']
  for (let k = 0; k < 46; k++) {
    const id = 14 + k
    const age = 35 + Math.floor(r() * 320)
    const store = 1 + Math.floor(r() * 3)
    const roll = r()
    const stage = roll < 0.18 ? 'hired' : roll < 0.78 ? 'rejected' : 'withdrawn'
    const toClose = 6 + Math.floor(r() * 30)
    const mode = modes[Math.floor(r() * modes.length)]
    const src = sources[Math.floor(r() * sources.length)]
    candidates.push({
      id, store_id: store, vacancy_id: store === 1 ? 6 : store === 2 ? 5 : null,
      first_name: names[Math.floor(r() * names.length)], last_name: surnames[Math.floor(r() * surnames.length)],
      email: '', phone: '', id_type: 'sa_id', id_number: '', nationality: 'South African',
      stage, source: src, source_detail: '', consent_given: 1, consent_method: 'Signed paper form', consent_date: daysAgo(age).slice(0, 10),
      rating: Math.floor(r() * 6), summary: '', purged: 0,
      home_area: '', transport: mode, commute_minutes: mode === 'own_car' ? 15 + Math.floor(r() * 30) : 30 + Math.floor(r() * 70),
      transport_cost: mode === 'walk' ? 0 : 600 + Math.floor(r() * 1400), late_shift_ok: r() < 0.6 ? 'yes' : 'needs_transport',
      licence: mode === 'own_car' ? 'B' : 'none', availability: 'full_time', other_stores: '',
      created_at: daysAgo(age), updated_at: daysAgo(age - toClose), stage_changed_at: daysAgo(age - toClose),
      hired_at: stage === 'hired' ? daysAgo(age - toClose) : null, closed_at: stage !== 'hired' ? daysAgo(age - toClose) : null,
      close_reason: stage === 'rejected' ? reasons[Math.floor(r() * reasons.length)] : stage === 'withdrawn' ? 'Took another job' : '',
    })
  }

  const checks = []
  let cid = 1
  const set = (cand, key, status, notes = '') => checks.push({ id: cid++, candidate_id: cand, check_key: key, status, notes, checked_at: daysAgo(1) })
  set(2, 'identity', 'passed', 'Original ID seen at store'); set(2, 'right_to_work', 'passed'); set(2, 'qualifications', 'passed', 'Matric confirmed via SAQA')
  set(2, 'employment', 'failed', 'Previous employer says he left in 2023, CV says 2025'); set(2, 'references', 'pending')
  set(4, 'identity', 'passed'); set(4, 'right_to_work', 'passed'); set(4, 'qualifications', 'passed'); set(4, 'employment', 'passed')
  set(4, 'references', 'passed', 'Two previous managers contacted'); set(4, 'criminal', 'pending', 'MIE check submitted')
  for (const c of candidates.filter((x) => x.stage === 'hired')) {
    for (const k of ['identity', 'right_to_work', 'qualifications', 'employment', 'references', 'criminal']) set(c.id, k, 'passed')
    set(c.id, 'credit', 'na')
  }
  for (const c of candidates.filter((x) => x.close_reason === 'Failed a verification check')) set(c.id, r() < 0.5 ? 'employment' : 'qualifications', 'failed')

  const activity = candidates.map((c, i) => ({ id: i + 1, candidate_id: c.id, user_id: 1, action: 'created', detail: `Candidate added (source: ${c.source})`, created_at: c.created_at }))
  const users = [
    { id: 1, name: 'Store Owner', email: 'owner@example.com', role: 'owner', store_id: null, stores: [], active: 1, created_at: daysAgo(400) },
    { id: 2, name: 'Wesley Sibanyoni', email: 'wesley.sibanyoni@gmail.com', role: 'admin', store_id: null, stores: [], active: 1, created_at: daysAgo(400) },
    { id: 3, name: 'Area Manager', email: 'area@example.com', role: 'area_manager', store_id: null, stores: [1, 2], active: 1, created_at: daysAgo(200) },
    { id: 4, name: 'Southgate Manager', email: 'southgate@example.com', role: 'manager', store_id: 2, stores: [], active: 1, created_at: daysAgo(300) },
    { id: 5, name: 'Greenstone Counter', email: 'counter@example.com', role: 'assistant', store_id: 1, stores: [], active: 1, created_at: daysAgo(90) },
    { id: 6, name: 'Bookkeeper', email: 'books@example.com', role: 'payroll', store_id: null, stores: [], active: 1, created_at: daysAgo(150) },
  ]
  const out = {
    user: null, users, stores, vacancies, candidates, checks, activity, documents: [],
    settings: { retention_months: 12, review_cycle_months: 6, storage_allowance_gb: 10, storage_threshold: 50 },
    employees: [], reviews: [], inboxItems: [], archivedCount: 0, archivedBytes: 0,
    inbox: {
      inbox_enabled: '1', inbox_host: 'imap.gmail.com', inbox_port: '993', inbox_secure: 'ssl', inbox_user: 'owner.demo@gmail.com', has_password: true,
      inbox_folder: 'INBOX', inbox_match: 'keywords', inbox_after: 'bin', inbox_label: 'Recruitment Desk CVs', inbox_store: '', inbox_days: '30', inbox_ack: '0',
      smtp_host: 'smtp.gmail.com', smtp_port: '465', inbox_last_run: daysAgo(0.01), inbox_last_result: { checked: 6, imported: 4, updated: 0, skipped: 2, errors: [] },
    },
    seq: { candidate: 200, vacancy: 100, check: 1000, activity: 1000, document: 1, store: 10, user: 10, employee: 1, review: 1 },
  }
  seedExtras(out)
  seedDesk(out)
  return out
}


// ---- extra demo data: email imports, employees, reviews, storage --------------------------
const SAMPLE_CV = (name, lines) => 'data:text/plain;base64,' + btoa(unescape(encodeURIComponent(`${name}\n\n${lines.join('\n')}\n\n(Demo file. Real CVs open here as PDF or Word.)`)))

export function seedExtras(db) {
  const r = rng(7)
  const review = (score, fit, matched, missing, flags = [], readable = true) => JSON.stringify({ score, fit, matched, missing, flags, readable, found: {}, reviewed_at: daysAgo(0), rules_version: 1 })
  const emailed = [
    ['Thabo', 'Nkosi', 1, 1, 'thabo.nkosi@example.com', '0723456789', review(82, 'strong', ['Matric / Grade 12', 'Experience: retail, sales, cashier, customer service, stock', '3+ years mentioned', 'Matches the role: sales, customer, service'], [])],
    ['Precious', 'Mahlangu', 2, 3, 'precious.m@example.com', '0835550142', review(54, 'possible', ['Matric / Grade 12', 'Experience: customer service, admin'], ['No retail, sales or cash-handling experience mentioned'])],
    ['Kyle', 'Smith', 3, 4, 'kyle.smith@example.com', '', review(31, 'weak', ['Experience: manager'], ['Matric not mentioned', 'Role needs a B licence — not mentioned'], [{ level: 'warning', text: 'No phone number found' }])],
    ['Nomsa', 'Radebe', 3, null, 'nomsa@example.com', '0614440021', review(null, 'unknown', [], [], [{ level: 'warning', text: 'Could not read the CV text (probably a scan or photo). Open it and review manually.' }], false)],
  ]
  for (const [fn, ln, store, vac, email, phone, rv] of emailed) {
    const id = db.seq.candidate++
    const t = daysAgo(r() * 2)
    db.candidates.push({
      id, store_id: store, vacancy_id: vac, first_name: fn, last_name: ln, email, phone, id_type: 'sa_id', id_number: '', nationality: '',
      stage: 'applied', source: 'Emailed to store', source_detail: `From ${email} · “Application for ${vac ? db.vacancies.find((v) => v.id === vac).title : 'any vacancy'}”`,
      consent_given: 1, consent_method: 'Emailed CV (applied voluntarily)', consent_date: t.slice(0, 10), rating: 0, summary: 'Email message:\nGood day, please find my CV attached.',
      purged: 0, home_area: '', transport: '', commute_minutes: null, transport_cost: null, late_shift_ok: '', licence: '', availability: '', other_stores: '',
      created_at: t, updated_at: t, stage_changed_at: t, hired_at: null, closed_at: null, close_reason: '', origin: 'email', auto_review: rv,
    })
    db.documents.push({ id: db.seq.document++, candidate_id: id, kind: 'cv', original_name: `${fn}_${ln}_CV.pdf`, mime: 'text/plain', size: 48000 + Math.floor(r() * 90000), sha256: '', uploaded_at: t, url: SAMPLE_CV(`${fn} ${ln}`, ['Matric', 'Retail experience']) })
    db.inboxItems.push({ id: db.inboxItems.length + 1, from_email: email, subject: `Application – ${fn} ${ln}`, received_at: t, candidate_id: id, status: 'imported', mail_state: 'bin', error: '', created_at: t })
  }
  db.inboxItems.push({ id: db.inboxItems.length + 1, from_email: '', subject: '', received_at: daysAgo(1), candidate_id: null, status: 'skipped', mail_state: 'inbox', error: 'Does not look like a job application', created_at: daysAgo(1) })

  const staff = [
    ['Zanele', 'Mthembu', 2, 'Weekend Sales Assistant', 70, 'probation', 10], ['Ruan', 'Coetzee', 1, 'Store Manager', 2100, 'active', null],
    ['Fatima', 'Pillay', 1, 'Buyer / Valuator', 900, 'active', null], ['Sibusiso', 'Radebe', 1, 'Sales Assistant', 400, 'active', null],
    ['Busi', 'Nkosi', 2, 'Cashier', 650, 'active', null], ['Themba', 'Shabalala', 2, 'Store Manager', 1500, 'active', null],
    ['Anele', 'Maseko', 3, 'Sales Assistant', 120, 'probation', null], ['Neo', 'Mabena', 3, 'Cashier', 820, 'notice', null],
    ['Karabo', 'Naidoo', 1, 'Sales Assistant', 1300, 'left', null],
  ]
  for (const [fn, ln, store, pos, daysIn, status, candId] of staff) {
    const id = db.seq.employee++
    db.employees.push({
      id, store_id: store, candidate_id: candId, employee_no: `CC${String(1000 + id)}`, first_name: fn, last_name: ln, id_number: '', phone: `08${2 + (id % 6)} 555 ${String(1000 + id * 7).slice(0, 4)}`,
      email: '', position: pos, start_date: daysAgo(daysIn).slice(0, 10), end_date: status === 'left' ? daysAgo(60).slice(0, 10) : null, status,
      home_area: '', transport: ['minibus_taxi', 'own_car', 'bus', 'walk'][id % 4], notes: '', source: candId ? 'hired' : 'excel', created_at: daysAgo(daysIn), updated_at: daysAgo(5),
    })
    if (status === 'probation') continue
    for (let k = Math.min(4, Math.floor(daysIn / 180)); k >= 1; k--) {
      const when = daysIn - k * 180 + 30
      if (when < 0) continue
      const s = {}
      for (const c of ['attendance', 'customer_service', 'sales', 'accuracy', 'procedures', 'teamwork']) s[c] = Math.max(1, Math.min(5, Math.round(2.6 + r() * 2.4)))
      const vals = Object.values(s)
      db.reviews.push({
        id: db.seq.review++, employee_id: id, review_date: daysAgo(daysIn - when).slice(0, 10), review_type: 'regular', scores: s,
        overall: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10, strengths: 'Reliable and good with customers.', improve: 'Cash-up accuracy on busy days.',
        goals: 'Complete the jewellery valuation course.', next_review: null, reviewer_id: 1, reviewer_name: 'Store Owner', source: k > 2 ? 'excel' : 'app', created_at: daysAgo(daysIn - when),
      })
    }
  }
}

// ---- demo: desk, calendar, notebook, pay day, monthly reports, notifications ----------------
const PAY_SIGN = { bonus: 1, incentive: 1, commission: 1, overtime: 1, expense: 1, deduction: -1, advance: -1, paye: -1, uif: -1 }
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function seedDesk(db) {
  const today = new Date()
  const at = (days, hm) => { const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days); return `${ymd(d)} ${hm}:00` }
  db.events = [
    { id: 1, user_id: 1, title: 'Interview: Thabo Nkosi', starts_at: at(1, '10:00'), ends_at: at(1, '10:30'), all_day: 0, location: 'Greenstone', notes: 'Sales Assistant', kind: 'interview', store_id: 1 },
    { id: 2, user_id: 1, title: 'Store managers meeting', starts_at: at(2, '08:30'), ends_at: at(2, '09:30'), all_day: 0, location: 'Southgate office', notes: '', kind: 'meeting', store_id: 2 },
    { id: 3, user_id: 1, title: 'Area manager visit', starts_at: at(6, '11:00'), ends_at: at(6, '13:00'), all_day: 0, location: 'Elgin', notes: '', kind: 'meeting', store_id: 3 },
    { id: 4, user_id: 1, title: 'Bible study', starts_at: at(3, '18:30'), ends_at: at(3, '20:00'), all_day: 0, location: 'Church', notes: '', kind: 'personal', store_id: null },
  ]
  db.notebook = [
    { id: 1, user_id: 1, title: 'Ideas for December', body: 'Extra weekend staff for Christmas rush.\nAsk Ruan about the year-end function.', pinned: 1, color: 'yellow', created_at: daysAgo(3), updated_at: daysAgo(1) },
    { id: 2, user_id: 1, title: 'Call the landlord', body: 'About the Southgate signage.', pinned: 0, color: '', created_at: daysAgo(2), updated_at: daysAgo(2) },
  ]
  db.prefs = {}
  db.schedule = { pay_day_rule: 'day:25', pay_reminder_days: '3', report_notice_days: '3', notify_email: '1', tasks_last_run: daysAgo(0.01) }
  db.businessBank = 'FNB'
  const banks = [['Capitec', '470010'], ['FNB', '250655'], ['Standard Bank', '051001'], ['ABSA', '632005'], ['Nedbank', '198765']]
  db.accounts = {}
  for (const e of db.employees) {
    if (e.status === 'left') continue
    const [bank, branch] = banks[e.id % banks.length]
    const acc = String(1000000000 + e.id * 7654321).slice(0, 10)
    Object.assign(e, {
      pay_type: e.position.includes('Weekend') ? 'hourly' : 'monthly', pay_rate: e.position.includes('Weekend') ? 32 : e.position.includes('Manager') ? 16500 : e.position.includes('Buyer') ? 8200 : 5600,
      bank_name: bank, account_holder: `${e.first_name} ${e.last_name}`, account_last4: acc.slice(-4), branch_code: branch, account_type: 'savings',
    })
    db.accounts[e.id] = acc
  }
  db.payRuns = []; db.payItems = []; db.monthly = []
  const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1)
  const p = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`
  db.monthly.push({ period: p, created_by: 'auto', created_at: `${ymd(new Date(today.getFullYear(), today.getMonth(), 0))} 18:00:00`, data: null })
  db.notifications = [
    { id: 1, kind: 'report', title: `${new Date(p + '-01').toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })} report is ready`, body: 'The full report is attached in your email and under Reports.', link: '#/reports', created_at: `${ymd(new Date(today.getFullYear(), today.getMonth(), 0))} 18:00:00`, read_at: null },
    { id: 2, kind: 'review', title: '1 staff review overdue', body: 'Overdue: Anele Maseko.', link: '#/employees', created_at: daysAgo(2), read_at: null },
  ]
  // one bonus already on this month to show how it looks
  const firstActive = db.employees.find((e) => e.status === 'active')
  if (firstActive) db.payItems.push({ id: 1, period: ymd(today).slice(0, 7), employee_id: firstActive.id, kind: 'incentive', label: 'Employee of the month', amount_cents: 50000, consent_note: '', created_at: daysAgo(1) })
  db.seq.event = 10; db.seq.note = 10; db.seq.payItem = 10; db.seq.notification = 10
}

function demoPayDate(period, rule) {
  const [y, m] = period.split('-').map(Number)
  const last = new Date(y, m, 0)
  const mm = /^day:(\d+)$/.exec(rule)
  let d = mm ? new Date(y, m - 1, Math.min(Number(mm[1]), last.getDate())) : last
  const hol = demoHolidays(y)
  while (d.getDay() === 0 || d.getDay() === 6 || hol.has(ymd(d))) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)
  return d
}
function demoHolidays(y) {
  const out = new Set()
  for (const md of ['01-01', '03-21', '04-27', '05-01', '06-16', '08-09', '09-24', '12-16', '12-25', '12-26']) {
    const d = new Date(`${y}-${md}T00:00:00`); out.add(ymd(d)); if (d.getDay() === 0) out.add(ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)))
  }
  return out
}

function payLine(db, e, period) {
  const run = db.payRuns.find((r) => r.period === period && r.employee_id === e.id)
  const items = db.payItems.filter((i) => i.period === period && i.employee_id === e.id)
  let base = null
  if (run && run.base_cents != null) base = run.base_cents
  else if (e.pay_rate != null) base = e.pay_type === 'monthly' ? e.pay_rate * 100 : e.pay_type === 'hourly' ? (run?.hours != null ? Math.round(e.pay_rate * 100 * run.hours) : null) : Math.round((e.pay_rate * 100 * 52) / 12)
  let add = 0, less = 0
  for (const i of items) (PAY_SIGN[i.kind] > 0 ? (add += i.amount_cents) : (less += i.amount_cents))
  return {
    base_cents: base, base_override: run?.base_cents != null, hours: run?.hours ?? null, items, extras_cents: add, deductions_cents: less,
    total_cents: base == null ? null : Math.max(0, base + add - less), paid_cents: run?.paid_cents ?? null, paid_at: run?.paid_at ?? null, reference: run?.reference ?? '', note: '',
  }
}
const payPeople = (db, period) => {
  const end = ymd(new Date(Number(period.slice(0, 4)), Number(period.slice(5)), 0))
  return db.employees.filter((e) => (!e.start_date || e.start_date <= end) && (e.status !== 'left' || (e.end_date && e.end_date >= `${period}-01`)))
}
const ensureRun = (db, period, id) => {
  let r = db.payRuns.find((x) => x.period === period && x.employee_id === id)
  if (!r) { r = { period, employee_id: id, base_cents: null, hours: null, paid_cents: null, paid_at: null, reference: '' }; db.payRuns.push(r) }
  return r
}
const stripBank = ({ ...e }) => e

function demoReport(db, period) {
  const start = `${period}-01`, endD = ymd(new Date(Number(period.slice(0, 4)), Number(period.slice(5)), 0)), end = `${endD} 23:59:59`
  const stores = db.stores.map((s) => {
    const cs = db.candidates.filter((c) => c.store_id === s.id && c.created_at >= start && c.created_at <= end)
    const hires = db.candidates.filter((c) => c.store_id === s.id && c.hired_at && c.hired_at >= start && c.hired_at <= end)
    const emps = db.employees.filter((e) => e.store_id === s.id)
    const revs = db.reviews.filter((r) => emps.some((e) => e.id === r.employee_id) && r.review_date >= start && r.review_date <= endD)
    return {
      store: s.name.replace('Cash Converters ', ''), applications: cs.length, from_email: cs.filter((c) => c.origin === 'email').length, hired: hires.length,
      median_days_to_hire: hires.length ? Math.round(hires.reduce((a, c) => a + (Date.parse(c.hired_at) - Date.parse(c.created_at)) / 864e5, 0) / hires.length) : null,
      not_successful: db.candidates.filter((c) => c.store_id === s.id && c.stage === 'rejected' && c.closed_at >= start && c.closed_at <= end).length,
      headcount: emps.filter((e) => (!e.start_date || e.start_date <= endD) && (!e.end_date || e.end_date > endD)).length,
      starters: emps.filter((e) => e.start_date >= start && e.start_date <= endD).length, leavers: emps.filter((e) => e.end_date && e.end_date >= start && e.end_date <= endD).length,
      reviews_done: revs.length, avg_review: revs.length ? Math.round((revs.reduce((a, r) => a + (r.overall || 0), 0) / revs.length) * 10) / 10 : null,
    }
  })
  const totals = {}
  for (const k of ['applications', 'hired', 'headcount', 'starters', 'leavers', 'reviews_done', 'from_email']) totals[k] = stores.reduce((a, s) => a + s[k], 0)
  const src = {}
  for (const c of db.candidates.filter((c) => c.created_at >= start && c.created_at <= end)) { src[c.source] ||= { source: c.source, applications: 0, hired: 0 }; src[c.source].applications++; if (c.hired_at) src[c.source].hired++ }
  const lines = payPeople(db, period).map((e) => payLine(db, e, period))
  return {
    period, label: new Date(`${period}-01`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' }), generated_at: nowSql(), totals, stores, sources: Object.values(src),
    pay: { pay_date: ymd(demoPayDate(period, db.schedule.pay_day_rule)), employees: lines.length, total: Math.round(lines.reduce((a, l) => a + (l.total_cents || 0), 0) / 100),
      bonuses_incentives: Math.round(lines.reduce((a, l) => a + l.extras_cents, 0) / 100), deductions: Math.round(lines.reduce((a, l) => a + l.deductions_cents, 0) / 100), marked_paid: lines.filter((l) => l.paid_at).length },
    reviews_overdue: 1, compliance: { missing_consent: db.candidates.filter((c) => !c.purged && !Number(c.consent_given)).length },
  }
}
const reportCsv = (r) => {
  const rows = [['Section', 'Item', 'Store', 'Value']]
  for (const [k, v] of Object.entries(r.totals)) rows.push(['Totals', k.replace(/_/g, ' '), 'All', v])
  for (const s of r.stores) for (const [k, v] of Object.entries(s)) if (k !== 'store') rows.push(['Stores', k.replace(/_/g, ' '), s.store, v ?? ''])
  for (const [k, v] of Object.entries(r.pay)) rows.push(['Pay', k.replace(/_/g, ' '), 'All', v])
  return '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')
}

let db = load()
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY))
    if (s?.stores) { s.documents.forEach((d) => { d.url ??= SAMPLE_CV(d.original_name, ['Demo file']) }); return s }
  } catch { /* storage blocked */ }
  return seed()
}
function save() { try { localStorage.setItem(KEY, JSON.stringify({ ...db, documents: db.documents.map(({ url, ...d }) => d) })) } catch { /* ignore */ } }
const log = (candidate_id, action, detail) =>
  db.activity.push({ id: db.seq.activity++, candidate_id, user_id: db.user?.id ?? null, action, detail, created_at: nowSql() })

const fail = (msg, status = 400) => { const e = new Error(msg); e.status = status; throw e }
const wait = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120))
const userName = (id) => db.users.find((u) => u.id === id)?.name ?? ''
const withNames = (rows) => rows.map((a) => ({ ...a, user_name: userName(a.user_id) }))
const ownerCount = () => db.users.filter((u) => u.role === 'owner' && Number(u.active)).length
const adminCount = () => db.users.filter((u) => u.role === 'admin' && Number(u.active)).length
// Same rules as the server (api/lib/app.php): permissions per role, and which stores a login sees.
const can = (p) => (ROLE_PERMS[db.user?.role] || []).includes(p)
const storeIds = () => can('stores.all') ? null : db.user.role === 'area_manager' ? (db.user.stores || []) : db.user.store_id ? [db.user.store_id] : []
const inScope = (x) => { const ids = storeIds(); return ids === null || ids.includes(Number(x.store_id)) }
const sessionFor = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, store_id: u.store_id, stores: u.stores || [], perms: ROLE_PERMS[u.role] || [] })
const SECURITY = ['login', 'logout', 'pin', 'push', 'user', 'user_delete', 'store', 'store_delete', 'settings', 'denied', 'system', 'password']
const ROUTE_NEED = {
  candidate: 'candidates.view', candidate_save: 'candidates.edit', stage: 'candidates.decide', check: 'candidates.decide', purge: 'candidates.delete',
  candidate_delete: 'candidates.delete', export: 'candidates.export', vacancy_save: 'vacancies.manage', vacancy_delete: 'vacancies.manage',
  store_save: 'stores.manage', store_active: 'stores.manage', store_delete: 'stores.manage', user_save: 'users.manage', user_active: 'users.manage',
  user_delete: 'users.manage', employee: 'employees.view', employee_save: 'employees.edit', employee_delete: 'employees.delete', payrun: 'pay.view',
  settings_save: 'settings.business', system: 'system', system_action: 'system', inbox_status: 'inbox.manage', monthly_reports: 'reports.monthly',
}
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || '')

export function resetDemo() { db = seed(); save() }

export async function demo(route, { params, body }) {
  if (!['login', 'me', 'pin_login', 'reset_request', 'reset_confirm'].includes(route) && !db.user) fail('Not signed in', 401)
  if (db.user && !db.user.perms) db.user = sessionFor(db.users.find((u) => u.id === db.user.id) || db.users[0])
  if (ROUTE_NEED[route] && !can(ROUTE_NEED[route])) fail('Your role does not allow this', 403)
  if (route === 'audit' && !can('audit.view') && !can('audit.system')) fail('Your role does not allow this', 403)
  switch (route) {
    case 'me': if (!db.user) fail('Not signed in', 401); return wait({ user: db.user })
    case 'login': {
      // Demo: any password works. Sign in with a sample login's email to see that role; anything else opens the owner.
      const u = db.users.find((x) => x.email === String(body.email || '').toLowerCase().trim() && Number(x.active)) || db.users.find((x) => x.role === 'owner')
      db.user = sessionFor(u); log(null, 'login', 'Signed in'); save()
      return wait({ user: db.user })
    }
    case 'demo_view_as': {
      // Demo banner switcher: see the dashboard as another role.
      const u = db.users.find((x) => x.role === body.role && Number(x.active)) || fail('No active login with that role')
      db.user = sessionFor(u); save(); return wait({ user: db.user })
    }
    case 'logout': db.user = null; save(); return wait({ ok: true })
    case 'reset_request': return wait({ ok: true, minutes: 15 })
    case 'reset_confirm':
      if (String(body.code || '').replace(/\D/g, '') !== '12345678') fail('That code is wrong. 4 tries left.')
      if (String(body.password || '').length < 10) fail('Use at least 10 characters for the new password')
      return wait({ ok: true })
    case 'pin_login': {
      const dev = (db.pins || []).find((p) => p.token === body.token)
      if (!dev) fail('PIN unlock is not set up on this device. Sign in with your password.', 404)
      if (dev.pin !== body.pin) {
        dev.failed = (dev.failed || 0) + 1
        if (dev.failed >= 5) { db.pins = db.pins.filter((p) => p !== dev); save(); fail('Too many wrong PINs. PIN unlock was switched off. Sign in with your password.', 403) }
        save(); fail(`Wrong PIN. ${5 - dev.failed} tries left.`, 401)
      }
      dev.failed = 0; dev.last_used = nowSql()
      db.user = sessionFor(db.users.find((u) => u.id === dev.user_id) || db.users.find((u) => u.role === 'owner')); save()
      return wait({ user: db.user })
    }
    case 'password': return wait({ ok: true })
    case 'bootstrap': {
      // Only what this role may see, like the real server.
      const { settings, notebook, prefs, notifications } = db
      const ids = storeIds()
      const stores = db.stores.filter((s) => ids === null || ids.includes(s.id))
      const seeCands = can('candidates.view')
      const candidates = seeCands ? db.candidates.filter(inScope) : []
      const vacancies = seeCands || can('vacancies.manage') ? db.vacancies.filter(inScope) : []
      const checks = seeCands ? db.checks.filter((k) => candidates.some((c) => c.id === k.candidate_id)) : []
      const employees = can('employees.view') ? db.employees.filter(inScope).map(stripBank).map((e) => {
        const o = { ...e }
        if (!can('pay.view')) for (const k of ['pay_type', 'pay_rate', 'bank_name', 'account_holder', 'account_last4', 'branch_code', 'account_type']) delete o[k]
        if (!can('employees.edit')) delete o.notes
        return o
      }) : []
      const reviews = can('reviews.view') ? db.reviews.filter((r) => employees.some((e) => e.id === r.employee_id)) : []
      const events = db.user.role === 'owner' ? db.events : db.events.filter((e) => e.user_id === db.user.id || (ids && ids.includes(Number(e.store_id))))
      const out = {
        stores, vacancies, candidates, checks, settings, employees, reviews, events, notebook, prefs,
        users: can('users.manage') ? db.users : [],
        notifications: (db.user.role === 'owner' ? notifications : notifications.filter((n) => n.user_id === db.user.id)).slice(0, 30),
        schedule: can('pay.manage') ? db.schedule : null, apply: db.apply || { enabled: true, jobboards: true },
      }
      if (can('inbox.manage')) out.inbox = { enabled: db.inbox.inbox_enabled === '1', mailbox: db.inbox.inbox_user, last_run: db.inbox.inbox_last_run, last_result: db.inbox.inbox_last_result }
      return wait(out)
    }
    case 'candidate': {
      const id = +params.id
      const candidate = db.candidates.find((c) => c.id === id) || fail('Not found', 404)
      return wait({
        candidate,
        documents: db.documents.filter((d) => d.candidate_id === id),
        checks: db.checks.filter((c) => c.candidate_id === id),
        activity: withNames(db.activity.filter((a) => a.candidate_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)),
      })
    }
    case 'candidate_save': {
      if (!body.first_name || !body.last_name) fail('First and last name are required')
      if (!Number(body.consent_given)) fail('POPIA consent must be recorded before saving personal information')
      if (!body.source) fail('Record where this CV came from')
      if (body.email && !isEmail(body.email)) fail('Email address looks wrong')
      const fields = pick(body, ['store_id', 'vacancy_id', 'first_name', 'last_name', 'email', 'phone', 'id_type', 'id_number', 'nationality', 'source', 'source_detail',
        'consent_given', 'consent_method', 'consent_date', 'rating', 'summary', 'home_area', 'transport', 'licence', 'availability', 'late_shift_ok',
        'possible_hire', 'pool_consent', 'pool_until', 'pool_note'])
      if (!Number(fields.possible_hire)) Object.assign(fields, { possible_hire: 0, pool_consent: 0, pool_until: null, pool_note: '' })
      fields.vacancy_id = body.vacancy_id ? Number(body.vacancy_id) : null
      fields.commute_minutes = body.commute_minutes === '' || body.commute_minutes == null ? null : Number(body.commute_minutes)
      fields.transport_cost = body.transport_cost === '' || body.transport_cost == null ? null : Number(body.transport_cost)
      fields.other_stores = (Array.isArray(body.other_stores) ? body.other_stores : []).join(',')
      if (body.id) {
        const c = db.candidates.find((x) => x.id === +body.id) || fail('Not found', 404)
        Object.assign(c, fields, { updated_at: nowSql() }); log(c.id, 'updated', 'Details edited'); save(); return wait({ candidate: c })
      }
      const t = nowSql()
      const c = { ...fields, id: db.seq.candidate++, stage: 'applied', purged: 0, created_at: t, updated_at: t, stage_changed_at: t, hired_at: null, closed_at: null, close_reason: '' }
      db.candidates.push(c); log(c.id, 'created', `Candidate added (source: ${c.source})`); save()
      return wait({ candidate: c })
    }
    case 'stage': {
      const c = db.candidates.find((x) => x.id === +body.id) || fail('Not found', 404)
      if (body.stage === 'rejected' && !String(body.note || '').trim()) fail('Give a job-related reason for not continuing')
      const from = c.stage, t = nowSql(), closed = CLOSED_STAGES.includes(body.stage)
      Object.assign(c, {
        stage: body.stage, updated_at: t, stage_changed_at: t,
        hired_at: body.stage === 'hired' ? t : from === 'hired' ? null : c.hired_at,
        closed_at: closed ? t : null, close_reason: closed ? String(body.note || '').slice(0, 255) : '',
      })
      log(c.id, 'stage', `${from} → ${body.stage}${body.note ? ` — ${body.note}` : ''}`)
      if (body.stage === 'hired' && !db.employees.some((e) => e.candidate_id === c.id)) {
        db.employees.push({ id: db.seq.employee++, store_id: c.store_id, candidate_id: c.id, employee_no: '', first_name: c.first_name, last_name: c.last_name, id_number: c.id_number,
          phone: c.phone, email: c.email, position: db.vacancies.find((v) => v.id === c.vacancy_id)?.title || '', start_date: t.slice(0, 10), end_date: null, status: 'probation',
          home_area: c.home_area, transport: c.transport, notes: '', source: 'hired', created_at: t, updated_at: t })
      }
      save(); return wait({ candidate: c })
    }
    case 'possible_hire': {
      const c = db.candidates.find((x) => x.id === +body.id) || fail('Not found', 404)
      const on = Number(body.on) ? 1 : 0
      const until = new Date(); until.setMonth(until.getMonth() + 12)
      Object.assign(c, { possible_hire: on, pool_consent: on && Number(body.pool_consent) ? 1 : 0, pool_until: on ? body.pool_until || until.toISOString().slice(0, 10) : null, pool_note: on ? body.pool_note || '' : '', updated_at: nowSql() })
      log(c.id, 'pool', on ? `Saved as possible hire until ${c.pool_until}` : 'Removed from possible hires'); save(); return wait({ candidate: c })
    }
    case 'candidate_delete': {
      const id = +body.id
      db.candidates = db.candidates.filter((c) => c.id !== id)
      db.checks = db.checks.filter((c) => c.candidate_id !== id)
      db.documents = db.documents.filter((c) => c.candidate_id !== id)
      db.activity = db.activity.filter((a) => a.candidate_id !== id)
      log(null, 'candidate_delete', `Candidate #${id} deleted completely`); save(); return wait({ ok: true })
    }
    case 'check': {
      let ch = db.checks.find((x) => x.candidate_id === +body.candidate_id && x.check_key === body.check_key)
      if (!ch) { ch = { id: db.seq.check++, candidate_id: +body.candidate_id, check_key: body.check_key }; db.checks.push(ch) }
      Object.assign(ch, { status: body.status, notes: body.notes || '', checked_at: nowSql() })
      touch(+body.candidate_id); log(+body.candidate_id, 'check', `${body.check_key}: ${body.status}${body.notes ? ` — ${body.notes}` : ''}`); save()
      return wait({ check: ch })
    }
    case 'note': touch(+body.candidate_id); log(+body.candidate_id, 'note', body.text); save(); return wait({ ok: true })
    case 'upload': {
      const file = body.get('file'), cand = +body.get('candidate_id')
      const doc = {
        id: db.seq.document++, candidate_id: cand, kind: body.get('kind'), original_name: file.name,
        mime: file.type, size: file.size, sha256: await sha256(file), uploaded_at: nowSql(), url: URL.createObjectURL(file),
      }
      db.documents.push(doc); touch(cand); log(cand, 'upload', `${doc.kind}: ${file.name}`); save(); return wait({ document: doc })
    }
    case 'doc_delete': {
      const d = db.documents.find((x) => x.id === +body.id)
      db.documents = db.documents.filter((x) => x.id !== +body.id)
      if (d) log(d.candidate_id, 'doc_delete', d.original_name); save(); return wait({ ok: true })
    }
    case 'vacancy_save': {
      if (!body.title) fail('Job title is required')
      const fields = pick(body, ['store_id', 'title', 'employment_type', 'status', 'closing_date', 'description', 'shift_start', 'shift_end', 'weekends', 'licence_required'])
      fields.store_id = Number(fields.store_id)
      fields.salary = body.salary === '' || body.salary == null ? null : Number(body.salary)
      if (body.id) { const v = db.vacancies.find((x) => x.id === +body.id); Object.assign(v, fields); log(null, 'vacancy', `Updated vacancy: ${v.title}`); save(); return wait({ vacancy: v }) }
      const v = { ...fields, id: db.seq.vacancy++, created_at: nowSql() }; db.vacancies.push(v); log(null, 'vacancy', `New vacancy: ${v.title}`); save(); return wait({ vacancy: v })
    }
    case 'vacancy_delete': {
      const v = db.vacancies.find((x) => x.id === +body.id) || fail('Vacancy not found', 404)
      const n = db.candidates.filter((c) => c.vacancy_id === v.id).length
      if (n) fail(`${n} candidate(s) applied for this role — set it to Closed instead so their history stays intact`)
      db.vacancies = db.vacancies.filter((x) => x.id !== v.id); log(null, 'vacancy_delete', `Deleted vacancy: ${v.title}`); save(); return wait({ ok: true })
    }
    case 'store_save': {
      const name = String(body.name || '').trim()
      if (name.length < 2) fail('Store name is required')
      if (body.email && !isEmail(body.email)) fail('Store email looks wrong')
      if (db.stores.some((s) => s.name.toLowerCase() === name.toLowerCase() && s.id !== Number(body.id))) fail('A store with that name already exists')
      const f = { name, phone: body.phone || '', email: body.email || '', address: body.address || '' }
      if (body.id) { Object.assign(db.stores.find((s) => s.id === +body.id), f); log(null, 'store', `Updated store: ${name}`) }
      else { db.stores.push({ ...f, id: db.seq.store++, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), active: 1, created_at: nowSql() }); log(null, 'store', `Added store: ${name}`) }
      save(); return wait({ ok: true })
    }
    case 'store_active': {
      const s = db.stores.find((x) => x.id === +body.id) || fail('Store not found', 404)
      const active = Number(body.active) ? 1 : 0
      if (!active && !db.stores.some((x) => x.id !== s.id && Number(x.active))) fail('You need at least one active store')
      if (!active) {
        const m = db.users.filter((u) => u.store_id === s.id && Number(u.active)).length
        if (m) fail(`${m} manager login(s) belong to this store — move or disable them first`)
        db.vacancies.forEach((v) => { if (v.store_id === s.id) v.status = 'closed' })
      }
      s.active = active; log(null, 'store', `${active ? 'Restored' : 'Archived'} store: ${s.name}`); save(); return wait({ ok: true })
    }
    case 'store_delete': {
      const s = db.stores.find((x) => x.id === +body.id) || fail('Store not found', 404)
      const c = db.candidates.filter((x) => x.store_id === s.id).length, v = db.vacancies.filter((x) => x.store_id === s.id).length
      const u = db.users.filter((x) => x.store_id === s.id).length
      if (c || v || u) fail(`This store still has ${c} candidate(s), ${v} vacancy(ies) and ${u} login(s). Archive it instead — that keeps the records you may legally need.`)
      if (db.stores.length === 1) fail('You cannot delete the only store')
      db.stores = db.stores.filter((x) => x.id !== s.id); log(null, 'store_delete', `Deleted store: ${s.name}`); save(); return wait({ ok: true })
    }
    case 'user_save': {
      const role = ROLE_ORDER.includes(body.role) ? body.role : 'manager'
      const f = { name: String(body.name || '').trim(), email: String(body.email || '').toLowerCase().trim(), role,
        store_id: ['manager', 'assistant'].includes(role) ? Number(body.store_id) || null : null,
        stores: role === 'area_manager' ? [...new Set((body.stores || []).map(Number).filter(Boolean))] : [] }
      if (!f.name || !isEmail(f.email)) fail('Enter a name and a valid email')
      const old = body.id ? db.users.find((x) => x.id === +body.id) || fail('User not found', 404) : null
      if ((role === 'admin' || old?.role === 'admin') && db.user.role !== 'admin') fail('Only IT support (an admin) can add or change an admin login', 403)
      if (old && old.id === db.user.id && role !== db.user.role) fail('You cannot change your own role')
      if (['manager', 'assistant'].includes(role) && !f.store_id) fail('Choose the store this person works at')
      if (role === 'area_manager' && !f.stores.length) fail('Choose the stores this area manager looks after')
      if (db.users.some((u) => u.email === f.email && u.id !== Number(body.id))) fail('Another login already uses that email')
      if (body.password && body.password.length < 10) fail('Password must be at least 10 characters')
      if (old) {
        if (old.role === 'owner' && role !== 'owner' && ownerCount() <= 1) fail('There must always be at least one owner')
        if (old.role === 'admin' && role !== 'admin' && adminCount() <= 1) fail('There must always be at least one admin (IT support)')
        Object.assign(old, f); log(null, 'user', `Updated login: ${f.email} (${f.role})`)
      } else {
        if (!body.password) fail('Set a starting password (10+ characters)')
        db.users.push({ ...f, id: db.seq.user++, active: 1, created_at: nowSql() }); log(null, 'user', `Added login: ${f.email} (${f.role})`)
      }
      save(); return wait({ ok: true })
    }
    case 'user_active': {
      const u = db.users.find((x) => x.id === +body.id) || fail('User not found', 404)
      const active = Number(body.active) ? 1 : 0
      if (u.role === 'admin' && active && db.user.role !== 'admin') fail('Only IT support (an admin) can switch an admin login back on', 403)
      if (!active && u.id === db.user.id) fail('You cannot disable your own login')
      if (!active && u.role === 'owner' && ownerCount() <= 1) fail('There must always be at least one active owner')
      if (!active && u.role === 'admin' && db.user.role === 'admin' && adminCount() <= 1) fail('There must always be at least one active admin')
      u.active = active; log(null, 'user', `${active ? 'Enabled' : 'Disabled'} login: ${u.email}`); save(); return wait({ ok: true })
    }
    case 'user_delete': {
      const u = db.users.find((x) => x.id === +body.id) || fail('User not found', 404)
      if (u.id === db.user.id) fail('You cannot delete your own login')
      if (u.role === 'admin' && db.user.role !== 'admin') fail('Only IT support (an admin) can delete an admin login', 403)
      if (u.role === 'owner' && ownerCount() <= 1) fail('There must always be at least one owner')
      if (u.role === 'admin' && adminCount() <= 1) fail('There must always be at least one admin (IT support)')
      db.users = db.users.filter((x) => x.id !== u.id); log(null, 'user_delete', `Deleted login: ${u.email}`); save(); return wait({ ok: true })
    }
    case 'system': {
      const checks = [
        ['PHP version', '8.2 (on Hostinger)', 'ok'], ['PHP extension: sodium', 'loaded', 'ok'], ['PHP extension: zip', 'loaded', 'ok'],
        ['Secure connection (HTTPS)', 'demo', 'ok'], ['Setup page removed', 'install.php still on the server', 'warn', 'Delete api/install.php in hPanel → File Manager'],
        ['File storage writable', 'yes', 'ok'], ['Daily reminders (cron job)', 'last ran ' + (db.schedule?.tasks_last_run || nowSql()), 'ok'],
        ['Active admin logins', String(adminCount()), adminCount() ? 'ok' : 'bad'], ['Active owner logins', String(ownerCount()), ownerCount() ? 'ok' : 'warn'],
      ].map(([label, value, status, fix = '']) => ({ label, value, status, fix }))
      return wait({
        checks, about: { php: '8.2 (demo)', database: 'mysql', database_size: 2.4e6, files: db.documents.length, files_size: db.documents.length * 180e3, server_time: nowSql(), timezone: 'Africa/Johannesburg' },
        counts: { logins: db.users.filter((u) => Number(u.active)).length, stores: db.stores.filter((s) => Number(s.active ?? 1)).length, candidates: db.candidates.filter((c) => !c.purged).length,
          employees: db.employees.filter((e) => e.status !== 'left').length, documents: db.documents.length, phones_with_alerts: 0, phones_with_pin: (db.pins || []).length },
        security: { failed_logins_7d: 0, blocked_now: 0 },
        cron: { state: db.cronSynced ? 'active' : 'never', last_run: db.cronSynced || '', minutes_ago: 0, last_result: db.cronSynced ? 'OK: CV inbox is switched off in Settings. | Reminders: nothing due' : '',
          script: 'ok', every_minutes: 15, schedule: '*/15 * * * *', command: '/usr/bin/php /home/u000000000/domains/yourdomain.co.za/public_html/api/cron.php', fallback_last_run: nowSql() },
        reminders: { pay_day_rule: db.schedule?.pay_day_rule || 'day:25', pay_reminder_days: db.schedule?.pay_reminder_days || 3, report_notice_days: db.schedule?.report_notice_days || 3, notify_email: db.schedule?.notify_email ?? '1' },
      })
    }
    case 'system_action': {
      if (body.action === 'cron_sync') db.cronSynced = nowSql()
      const msg = { repair: 'Database tables and storage folder checked. Anything missing was recreated.', cleanup: 'Cleaned up 0 old log line(s) (demo).',
        unblock: 'Nobody was locked out.', apply: 'Reminders applied. Nothing is due right now.',
        cron_sync: 'Cron script is present and unchanged. The cron job is running (demo).', push_test: 'No device of yours has alerts switched on (demo).' }[body.action] || fail('Unknown action')
      log(null, 'system', `Maintenance: ${body.action}`); save(); return wait({ ok: true, message: msg })
    }
    case 'purge': {
      const c = db.candidates.find((x) => x.id === +body.id) || fail('Not found', 404)
      if (!CLOSED_STAGES.includes(c.stage)) fail('Only unsuccessful or withdrawn candidates can be purged')
      Object.assign(c, { first_name: '', last_name: '', email: '', phone: '', id_number: '', nationality: '', summary: '', source_detail: '', home_area: '', purged: 1, updated_at: nowSql() })
      db.documents = db.documents.filter((d) => d.candidate_id !== c.id)
      db.checks.forEach((ch) => { if (ch.candidate_id === c.id) ch.notes = '' })
      db.activity = db.activity.filter((a) => a.candidate_id !== c.id)
      log(c.id, 'purge', 'Personal information deleted (POPIA retention)'); save(); return wait({ ok: true })
    }
    case 'export': {
      const id = +params.id
      log(id, 'export', 'Data subject export downloaded'); save()
      return wait({
        exported_at: nowSql(), candidate: db.candidates.find((c) => c.id === id),
        checks: db.checks.filter((c) => c.candidate_id === id),
        documents: db.documents.filter((d) => d.candidate_id === id).map(({ url, ...d }) => d),
        activity: db.activity.filter((a) => a.candidate_id === id),
      })
    }
    case 'log_export':
      log(null, 'export', `Exported ${body.what} (${body.personal ? 'WITH personal information' : 'anonymised'}, ${body.rows} rows)`); save(); return wait({ ok: true })
    case 'audit':
      return wait({ rows: withNames([...db.activity].filter((a) => can('audit.view') || SECURITY.includes(a.action)).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).slice(0, 300)) })
    case 'settings_save':
      for (const k of ['retention_months', 'review_cycle_months', 'storage_allowance_gb', 'storage_threshold']) if (body[k] !== undefined) db.settings[k] = Number(body[k])
      log(null, 'settings', 'Settings changed'); save(); return wait({ settings: db.settings })
    case 'inbox_status':
      return wait({ settings: { ...db.inbox, inbox_pass: undefined, has_password: !!db.inbox.has_password }, items: [...db.inboxItems].reverse().slice(0, 40), sodium: true })
    case 'inbox_settings_save': {
      const { confirm_password, inbox_pass, clear_password, ...rest } = body
      Object.assign(db.inbox, rest)
      if (inbox_pass) db.inbox.has_password = true
      log(null, 'inbox', 'Mailbox settings updated'); save(); return wait({ settings: { ...db.inbox } })
    }
    case 'inbox_test':
      return wait(db.inbox.has_password ? { ok: true, gmail: true, folders: ['INBOX', '[Gmail]/Bin', '[Gmail]/Sent Mail', 'Recruitment Desk CVs'], trash: '[Gmail]/Bin' } : { ok: false, error: 'Add the app password first' })
    case 'inbox_run': {
      // Demo: one new sample application arrives each time.
      const n = db.inboxItems.length
      const names = [['Lwazi', 'Dube'], ['Palesa', 'Molefe'], ['Musa', 'Zwane'], ['Ruth', 'Adams']]
      const [fn, ln] = names[n % names.length]
      const id = db.seq.candidate++, t = nowSql(), score = 45 + ((n * 17) % 45)
      db.candidates.push({
        id, store_id: 1, vacancy_id: 1, first_name: fn, last_name: ln, email: `${fn}.${ln}@example.com`.toLowerCase(), phone: '0715550' + (100 + n), id_type: 'sa_id', id_number: '', nationality: '',
        stage: 'applied', source: 'Emailed to store', source_detail: `From ${fn.toLowerCase()}@example.com · “Sales Assistant application”`, consent_given: 1, consent_method: 'Emailed CV (applied voluntarily)',
        consent_date: t.slice(0, 10), rating: 0, summary: '', purged: 0, home_area: '', transport: '', commute_minutes: null, transport_cost: null, late_shift_ok: '', licence: '', availability: '', other_stores: '',
        created_at: t, updated_at: t, stage_changed_at: t, hired_at: null, closed_at: null, close_reason: '', origin: 'email',
        auto_review: JSON.stringify({ score, fit: score >= 65 ? 'strong' : 'possible', matched: ['Matric / Grade 12', 'Experience: sales, customer service'], missing: score < 65 ? ['Less than a year of experience mentioned'] : [], flags: [], readable: true, reviewed_at: t }),
      })
      db.inboxItems.push({ id: n + 1, from_email: `${fn.toLowerCase()}@example.com`, subject: 'Sales Assistant application', received_at: t, candidate_id: id, status: 'imported', mail_state: 'bin', error: '', created_at: t })
      const result = { checked: 3, imported: 1, updated: 0, skipped: 2, errors: [], at: t }
      db.inbox.inbox_last_run = t; db.inbox.inbox_last_result = result
      log(id, 'email_import', 'Created from email (demo)'); save(); return wait({ result })
    }
    case 'not_a_cv': {
      const id = +body.id
      const it = db.inboxItems.find((x) => x.candidate_id === id)
      if (it) Object.assign(it, { status: 'not_cv', candidate_id: null, from_email: '', subject: '' })
      db.candidates = db.candidates.filter((c) => c.id !== id)
      db.documents = db.documents.filter((d) => d.candidate_id !== id)
      log(null, 'not_cv', 'Imported email marked as not a CV (demo)'); save(); return wait({ ok: true, message: 'The email is back in the inbox.' })
    }
    case 'rereview': {
      const c = db.candidates.find((x) => x.id === +body.id) || fail('Not found', 404)
      if (!db.documents.some((d) => d.candidate_id === c.id && d.kind === 'cv')) fail('Upload a CV first (document type: CV)')
      const rv = JSON.parse(c.auto_review || '{"matched":[],"missing":[],"flags":[]}')
      rv.reviewed_at = nowSql(); rv.score ??= 50; rv.fit ??= 'possible'; rv.readable = true
      c.auto_review = JSON.stringify(rv); save(); return wait({ review: rv })
    }
    case 'employee': {
      const e = db.employees.find((x) => x.id === +params.id) || fail('Employee not found', 404)
      return wait({ employee: e, reviews: db.reviews.filter((r) => r.employee_id === e.id).sort((a, b) => b.review_date.localeCompare(a.review_date)) })
    }
    case 'employee_save': {
      if (!String(body.first_name || '').trim() || !String(body.last_name || '').trim()) fail('First and last name are required')
      const f = pick(body, ['store_id', 'employee_no', 'first_name', 'last_name', 'id_number', 'phone', 'email', 'position', 'start_date', 'end_date', 'status', 'home_area', 'transport', 'notes'])
      f.store_id = Number(f.store_id)
      if (body.id) { const e = db.employees.find((x) => x.id === +body.id); Object.assign(e, f, { updated_at: nowSql() }); save(); return wait({ employee: e }) }
      const e = { ...f, id: db.seq.employee++, candidate_id: null, source: 'manual', created_at: nowSql(), updated_at: nowSql() }
      db.employees.push(e); log(null, 'employee', `Added employee ${e.first_name} ${e.last_name}`); save(); return wait({ employee: e })
    }
    case 'employee_delete':
      db.employees = db.employees.filter((e) => e.id !== +body.id); db.reviews = db.reviews.filter((r) => r.employee_id !== +body.id); save(); return wait({ ok: true })
    case 'review_save': {
      const scores = Object.fromEntries(Object.entries(body.scores || {}).filter(([, v]) => v >= 1 && v <= 5))
      const vals = Object.values(scores)
      if (!vals.length) fail('Score at least one area from 1 to 5')
      const overall = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
      const f = { review_date: body.review_date, review_type: body.review_type, scores, overall, strengths: body.strengths || '', improve: body.improve || '', goals: body.goals || '', next_review: body.next_review || null }
      if (body.id) Object.assign(db.reviews.find((r) => r.id === +body.id), f)
      else db.reviews.push({ ...f, id: db.seq.review++, employee_id: +body.employee_id, reviewer_id: db.user.id, reviewer_name: db.user.name, source: 'app', created_at: nowSql() })
      const e = db.employees.find((x) => x.id === +body.employee_id)
      if (e?.status === 'probation' && body.end_probation) e.status = 'active'
      log(null, 'review', `Review saved: ${overall}/5`); save(); return wait({ ok: true })
    }
    case 'review_delete': db.reviews = db.reviews.filter((r) => r.id !== +body.id); save(); return wait({ ok: true })
    case 'employees_import': {
      const res = { created: 0, updated: 0, skipped: 0, reviews: 0, errors: [] }
      for (const row of (body.rows || []).slice(0, 3000)) {
        if (!row.first_name || !row.last_name) { res.skipped++; res.errors.push(`Row ${row._row}: first and last name are required`); continue }
        const store = db.stores.find((s) => row.store && s.name.toLowerCase().includes(String(row.store).toLowerCase().replace('cash converters', '').trim()))
        const f = {
          store_id: store?.id ?? Number(body.store_id), employee_no: row.employee_no || '', first_name: row.first_name, last_name: row.last_name, id_number: row.id_number || '',
          phone: row.phone || '', email: row.email || '', position: row.position || '', start_date: row.start_date || null, end_date: row.end_date || null,
          status: row.end_date ? 'left' : row.status || 'active', home_area: '', transport: '', notes: row.notes || '',
        }
        let e = db.employees.find((x) => (f.id_number && x.id_number === f.id_number) || (f.employee_no && x.employee_no === f.employee_no) ||
          (x.first_name.toLowerCase() === f.first_name.toLowerCase() && x.last_name.toLowerCase() === f.last_name.toLowerCase() && x.store_id === f.store_id))
        if (e && !body.update_existing) res.skipped++
        else if (e) { Object.assign(e, f); res.updated++ }
        else { e = { ...f, id: db.seq.employee++, candidate_id: null, source: 'excel', created_at: nowSql(), updated_at: nowSql() }; db.employees.push(e); res.created++ }
        if (row.review_date && (row.review_overall || row.review_comments) && !db.reviews.some((r) => r.employee_id === e.id && r.review_date === row.review_date)) {
          let o = row.review_overall ? Number(row.review_overall) : null
          if (o > 10) o = Math.round(o / 2) / 10; else if (o > 5) o = Math.round(o * 5) / 10
          db.reviews.push({ id: db.seq.review++, employee_id: e.id, review_date: row.review_date, review_type: 'regular', scores: {}, overall: o, strengths: row.review_comments || '', improve: '', goals: '', next_review: null, reviewer_name: row.reviewer || 'Imported from Excel', source: 'excel', created_at: nowSql() })
          res.reviews++
        }
      }
      log(null, 'employees_import', `Excel import: ${res.created} added, ${res.updated} updated`); save(); return wait(res)
    }
    case 'storage_stats': {
      const files = db.documents.filter((d) => !d.archived_at)
      const used = 5.42 * 1073741824 - db.archivedBytes
      return wait({ files: files.length + 812, file_bytes: used - 31e6, db_bytes: 31e6, used_bytes: used, archived_files: db.archivedCount, archived_bytes: db.archivedBytes,
        allowance_gb: db.settings.storage_allowance_gb ?? 10, percent: Math.round((used / ((db.settings.storage_allowance_gb ?? 10) * 1073741824)) * 1000) / 10, threshold: db.settings.storage_threshold ?? 50 })
    }
    case 'archive_list': {
      const old = db.candidates.filter((c) => CLOSED_STAGES.includes(c.stage) || c.stage === 'hired').slice(0, 12)
      const files = []
      for (const c of old) {
        const url = SAMPLE_CV(`${c.first_name} ${c.last_name}`, ['Archived demo CV'])
        const blob = await (await fetch(url)).blob()
        files.push({ id: 90000 + c.id, candidate_id: c.id, kind: 'cv', original_name: `${c.first_name}_${c.last_name}_CV.txt`, size: blob.size, sha256: await sha256(blob), uploaded_at: c.created_at, first_name: c.first_name, last_name: c.last_name, stage: c.stage, store_id: c.store_id, url })
      }
      return wait({ files })
    }
    case 'archive_confirm': {
      const n = (body.items || []).length
      db.archivedCount += n; db.archivedBytes += n * 180 * 1048576 // pretend each was a large scanned CV, so the meter visibly drops
      log(null, 'archive', `Archived ${n} file(s) to the laptop (demo)`); save(); return wait({ archived: n, bytes: n * 180 * 1048576 })
    }
    case 'pin_setup': {
      if (!/^\d{4}$/.test(body.pin || '')) fail('The PIN must be 4 digits')
      if (['0000', '1111', '1234', '4321', '2222', '9999', '1212', '0123'].includes(body.pin)) fail('That PIN is too easy to guess. Choose another.')
      const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
      db.pins = [...(db.pins || []), { id: Date.now(), token, pin: body.pin, label: body.label || 'Phone', created_at: nowSql(), last_used: null, failed: 0 }]
      save(); return wait({ token })
    }
    case 'pin_devices': return wait({ devices: (db.pins || []).map(({ token, pin, ...d }) => d) })
    case 'pin_remove': db.pins = (db.pins || []).filter((p) => (body.token ? p.token !== body.token : p.id !== body.id)); save(); return wait({ ok: true })
    case 'apply_settings_save':
      db.apply = { enabled: body.apply_enabled !== undefined ? !!body.apply_enabled : db.apply?.enabled ?? true, jobboards: body.inbox_jobboards !== undefined ? !!body.inbox_jobboards : db.apply?.jobboards ?? true }
      save(); return wait({ ok: true })
    case 'prefs_save': db.prefs = body.prefs || {}; save(); return wait({ ok: true })
    case 'event_save': {
      if (!String(body.title || '').trim()) fail('Give the event a title')
      if (!body.starts_at) fail('Choose a date')
      const start = body.starts_at.replace('T', ' ').length === 10 ? `${body.starts_at} 00:00:00` : `${body.starts_at.replace('T', ' ').slice(0, 16)}:00`
      const end = body.ends_at ? `${body.ends_at.replace('T', ' ').slice(0, 16)}:00` : null
      if (end && end < start) fail('The end is before the start')
      const f = { title: body.title, starts_at: start, ends_at: end, all_day: Number(body.all_day) ? 1 : 0, location: body.location || '', notes: body.notes || '', kind: body.kind || 'meeting', store_id: body.store_id || null }
      if (body.id) Object.assign(db.events.find((e) => e.id === body.id), f)
      else db.events.push({ ...f, id: db.seq.event++, user_id: 1 })
      save(); return wait({ ok: true })
    }
    case 'event_delete': db.events = db.events.filter((e) => e.id !== body.id); save(); return wait({ ok: true })
    case 'notebook_save': {
      let n = body.id && db.notebook.find((x) => x.id === body.id)
      const f = { title: body.title || '', body: body.body || '', pinned: Number(body.pinned) ? 1 : 0, color: body.color || '', updated_at: nowSql() }
      if (n) Object.assign(n, f)
      else { n = { ...f, id: db.seq.note++, user_id: 1, created_at: nowSql() }; db.notebook.unshift(n) }
      db.notebook.sort((a, b) => b.pinned - a.pinned || b.updated_at.localeCompare(a.updated_at))
      save(); return wait({ note: n })
    }
    case 'notebook_delete': db.notebook = db.notebook.filter((n) => n.id !== body.id); save(); return wait({ ok: true })
    case 'ics_link': return wait({ token: 'demo' })
    case 'notifications_read':
      for (const n of db.notifications) if (body.all || n.id === body.id) n.read_at ??= nowSql()
      save(); return wait({ ok: true })
    case 'employee_pay_save': {
      const e = db.employees.find((x) => x.id === +body.id) || fail('Employee not found', 404)
      const acc = String(body.account_no || '').replace(/\D/g, '')
      if (acc && (acc.length < 6 || acc.length > 16)) fail('Account number should be 6 to 16 digits')
      if (body.branch_code && String(body.branch_code).replace(/\D/g, '').length !== 6) fail('Branch code should be 6 digits (universal branch codes are fine)')
      Object.assign(e, { pay_type: body.pay_type, pay_rate: body.pay_rate === '' ? null : Number(body.pay_rate), bank_name: body.bank_name, account_holder: body.account_holder, branch_code: body.branch_code, account_type: body.account_type })
      if (acc) { db.accounts[e.id] = acc; e.account_last4 = acc.slice(-4) }
      log(null, 'pay', `Pay/bank details updated for employee #${e.id}`); save(); return wait({ employee: stripBank(e) })
    }
    case 'employee_bank_reveal': return wait({ account_no: db.accounts[+body.id] || '' })
    case 'payrun': {
      const period = params.period || nowSql().slice(0, 7)
      const people = payPeople(db, period).map((e) => ({ ...stripBank(e), pay: payLine(db, e, period) }))
      const totals = { missing: people.filter((p) => p.pay.total_cents == null).length }
      return wait({ period, label: new Date(`${period}-01`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' }), pay_date: ymd(demoPayDate(period, db.schedule.pay_day_rule)), people, totals, business_bank: db.businessBank })
    }
    case 'payrun_base': {
      const r = ensureRun(db, body.period, +body.employee_id)
      if (r.paid_at) fail('Already marked as paid. Undo “paid” first to change it.')
      r.base_cents = body.base === '' || body.base == null ? null : Math.round(Number(body.base) * 100)
      r.hours = body.hours === '' || body.hours == null ? null : Number(body.hours)
      save(); return wait({ pay: payLine(db, db.employees.find((e) => e.id === +body.employee_id), body.period) })
    }
    case 'pay_item_save': {
      const cents = Math.round(Number(body.amount || 0) * 100)
      if (cents <= 0) fail('Enter an amount above R0')
      if (PAY_SIGN[body.kind] < 0 && !['paye', 'uif'].includes(body.kind) && !String(body.consent_note || '').trim()) fail('Note the employee’s written agreement for this deduction (required by the BCEA, section 34)')
      if (ensureRun(db, body.period, +body.employee_id).paid_at) fail('Already marked as paid. Undo “paid” first to change it.')
      db.payItems.push({ id: db.seq.payItem++, period: body.period, employee_id: +body.employee_id, kind: body.kind, label: body.label || '', amount_cents: cents, consent_note: body.consent_note || '', created_at: nowSql() })
      save(); return wait({ pay: payLine(db, db.employees.find((e) => e.id === +body.employee_id), body.period) })
    }
    case 'pay_item_delete': {
      const it = db.payItems.find((x) => x.id === +body.id) || fail('Not found', 404)
      db.payItems = db.payItems.filter((x) => x.id !== it.id); save()
      return wait({ pay: payLine(db, db.employees.find((e) => e.id === it.employee_id), it.period) })
    }
    case 'payrun_mark': {
      const ids = body.employee_ids || [body.employee_id]
      let done = 0, sum = 0
      for (const id of ids) {
        const e = db.employees.find((x) => x.id === +id); const line = payLine(db, e, body.period); const r = ensureRun(db, body.period, +id)
        if (body.paid) { if (r.paid_at || line.total_cents == null) continue; Object.assign(r, { paid_at: nowSql(), paid_cents: line.total_cents, reference: body.reference || '' }); sum += line.total_cents }
        else Object.assign(r, { paid_at: null, paid_cents: null, reference: '' })
        done++
      }
      log(null, 'pay', body.paid ? `Marked ${done} paid` : `Undid paid for ${done}`); save(); return wait({ done, paid_cents: sum })
    }
    case 'payrun_bank': return wait({ accounts: db.accounts })
    case 'payrun_export': {
      const ref = `Salary ${new Date(`${body.period}-01`).toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' })}`
      const rows = [['Beneficiary name', 'Bank', 'Branch code', 'Account number', 'Account type', 'Amount', 'Their reference']]
      for (const e of payPeople(db, body.period)) {
        const l = payLine(db, e, body.period)
        if (l.total_cents == null || (body.unpaid_only && l.paid_at)) continue
        rows.push([e.account_holder, e.bank_name, e.branch_code, db.accounts[e.id] || '', e.account_type, (l.total_cents / 100).toFixed(2), ref])
      }
      return wait({ csv: '﻿' + rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n'), filename: `pay-run-${body.period}.csv` })
    }
    case 'monthly_reports': return wait({ reports: db.monthly.map(({ data, ...r }) => r).sort((a, b) => b.period.localeCompare(a.period)) })
    case 'monthly_report': {
      const r = db.monthly.find((x) => x.period === params.period) || fail('Report not found', 404)
      r.data ||= demoReport(db, r.period)
      return wait({ report: r.data, csv: reportCsv(r.data) })
    }
    case 'monthly_report_generate': {
      const data = demoReport(db, body.period)
      const ex = db.monthly.find((x) => x.period === body.period)
      if (ex) Object.assign(ex, { data, created_by: 'user', created_at: nowSql() }); else db.monthly.push({ period: body.period, data, created_by: 'user', created_at: nowSql() })
      save(); return wait({ report: data })
    }
    case 'schedule_save':
      Object.assign(db.schedule, { pay_day_rule: body.pay_day_rule, pay_reminder_days: String(body.pay_reminder_days), report_notice_days: String(body.report_notice_days), notify_email: body.notify_email ? '1' : '0' })
      if (body.business_bank !== undefined) db.businessBank = body.business_bank
      save(); return wait({ schedule: db.schedule })
    case 'tasks_run': {
      const pd = demoPayDate(nowSql().slice(0, 7), db.schedule.pay_day_rule)
      const days = Math.round((pd - new Date(new Date().toDateString())) / 864e5)
      const done = []
      if (days >= 0 && days <= Number(db.schedule.pay_reminder_days) && !db.notifications.some((n) => n.kind === 'pay')) {
        db.notifications.unshift({ id: db.seq.notification++, kind: 'pay', title: `Pay day is ${pd.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}`, body: 'Open Pay day to check amounts.', link: '#/payday', created_at: nowSql(), read_at: null })
        done.push('pay-reminder')
      }
      db.schedule.tasks_last_run = nowSql(); save(); return wait({ done })
    }
    case 'link_fetch': {
      if (!/^https:\/\//.test(body.url || '')) fail('Paste the full link, starting with https://')
      // Demo: return a small sample staff sheet as CSV instead of downloading.
      const csv = 'Employee Name,Branch,Job Title,Date Started,Last Review Date,Rating,Manager Comments\n"Mokoena, Thandi",Greenstone,Sales Assistant,2022-03-01,2026-02-15,82%,Strong sales\nPeter van Wyk,Southgate,Buyer,15/07/2019,30/11/2025,3.5,Needs to improve cash-ups\n'
      return wait({ name: 'linked-sheet.csv', data: btoa(csv) })
    }
    default: fail(`Unknown route ${route}`, 404)
  }
}

function touch(id) { const c = db.candidates.find((x) => x.id === id); if (c) c.updated_at = nowSql() }
function pick(o, keys) { const r = {}; for (const k of keys) if (k in o) r[k] = o[k]; return r }
async function sha256(file) {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
