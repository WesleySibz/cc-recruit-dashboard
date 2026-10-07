// Shared constants and pure helpers. Both the PHP API and demo mode return the
// same shapes, so everything derived (KPIs, duplicates, compliance flags) lives here.

export const STAGES = [
  { key: 'applied', label: 'Applied' },
  { key: 'screening', label: 'Screening' },
  { key: 'interview', label: 'Interview' },
  { key: 'verification', label: 'Verification' },
  { key: 'offer', label: 'Offer' },
  { key: 'hired', label: 'Hired' },
  { key: 'rejected', label: 'Not successful' },
  { key: 'withdrawn', label: 'Withdrawn' },
]
export const ACTIVE_STAGES = ['applied', 'screening', 'interview', 'verification', 'offer']
export const CLOSED_STAGES = ['rejected', 'withdrawn']
export const stageLabel = (k) => STAGES.find((s) => s.key === k)?.label ?? k

export const SOURCES = [
  'Walk-in CV drop-off',
  'Emailed to store',
  'Staff referral',
  'Cash Converters careers page',
  'Apply page',
  'LinkedIn',
  'CareerJunction',
  'Gumtree',
  'SA Youth',
  'In-store poster',
  'Facebook',
  'WhatsApp',
  'Indeed',
  'PNet',
  'Careers24',
  'Dept of Labour / ESSA',
  'Recruitment agency',
  'Other',
]

export const CONSENT_METHODS = ['Signed paper form', 'Email confirmation', 'WhatsApp confirmation', 'Online form']

export const DOC_KINDS = [
  { key: 'cv', label: 'CV' },
  { key: 'id', label: 'ID / passport copy' },
  { key: 'qualification', label: 'Qualification / matric certificate' },
  { key: 'reference', label: 'Reference letter' },
  { key: 'consent', label: 'Signed consent form' },
  { key: 'permit', label: 'Work permit' },
  { key: 'other', label: 'Other' },
]
export const docKindLabel = (k) => DOC_KINDS.find((d) => d.key === k)?.label ?? k

// The "truth" checklist. `law` is shown as guidance next to each check.
export const CHECKS = [
  {
    key: 'identity',
    label: 'Identity confirmed',
    help: 'Original ID/passport seen in person and matches the CV name, photo and ID number.',
    law: 'Supports FICA-style KYC practice and the Second-Hand Goods Act duty to know who handles goods.',
  },
  {
    key: 'right_to_work',
    label: 'Right to work in SA',
    help: 'SA citizen / permanent resident, or a valid work permit has been seen and copied.',
    law: 'Immigration Act s38 — employers may not employ a foreign national without a valid permit.',
  },
  {
    key: 'qualifications',
    label: 'Qualifications verified',
    help: 'Matric / diplomas confirmed with the school, institution or SAQA (NLRD).',
    law: 'Misrepresenting qualifications is an offence under the NQF Act s32B (2019 amendment).',
  },
  {
    key: 'employment',
    label: 'Employment history verified',
    help: 'Previous employers confirm dates and job title. Unexplained gaps discussed in interview.',
    law: 'Reference checks need the candidate’s consent under POPIA.',
  },
  {
    key: 'references',
    label: 'Two references contacted',
    help: 'At least two work references spoken to; notes recorded below.',
    law: 'POPIA s18 — tell the candidate who you will contact.',
  },
  {
    key: 'criminal',
    label: 'Criminal record check',
    help: 'SAPS / MIE check done with written consent. Only consider offences relevant to the job.',
    law: 'Written consent required. Inherent job requirement for roles handling goods and cash.',
  },
  {
    key: 'credit',
    label: 'Credit check (cash roles only)',
    help: 'Only for roles handling cash or loans. Mark N/A otherwise.',
    law: 'National Credit Act regulations — employment credit checks only with consent and when relevant to the role.',
  },
]
export const CHECK_STATUSES = [
  { key: 'pending', label: 'Pending' },
  { key: 'passed', label: 'Verified' },
  { key: 'failed', label: 'Problem found' },
  { key: 'na', label: 'Not applicable' },
]

// ---- South African ID number --------------------------------------------
// YYMMDD SSSS C A Z — Luhn check digit, SSSS < 5000 female, C 0 = citizen, 1 = permanent resident.
export function parseSaId(raw) {
  const id = String(raw || '').replace(/\s/g, '')
  if (!id) return null
  if (!/^\d{13}$/.test(id)) return { valid: false, reason: 'Must be exactly 13 digits' }
  const yy = +id.slice(0, 2), mm = +id.slice(2, 4), dd = +id.slice(4, 6)
  const nowYY = new Date().getFullYear() % 100
  const year = yy > nowYY ? 1900 + yy : 2000 + yy
  const dob = new Date(year, mm - 1, dd)
  if (dob.getMonth() !== mm - 1 || dob.getDate() !== dd) return { valid: false, reason: 'Date of birth part is not a real date' }
  if (!luhn(id)) return { valid: false, reason: 'Check digit fails — number mistyped or not genuine' }
  const c = id[10]
  if (c !== '0' && c !== '1') return { valid: false, reason: 'Citizenship digit must be 0 or 1' }
  const age = Math.floor((Date.now() - dob.getTime()) / (365.25 * 864e5))
  return {
    valid: true,
    dob: `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
    age,
    gender: +id.slice(6, 10) < 5000 ? 'Female' : 'Male',
    citizenship: c === '0' ? 'SA citizen' : 'Permanent resident',
  }
}

function luhn(num) {
  let sum = 0
  for (let i = 0; i < num.length; i++) {
    let d = +num[num.length - 1 - i]
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}

// ---- Derived data ---------------------------------------------------------
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9@.]/g, '')
const normPhone = (s) => String(s || '').replace(/\D/g, '').replace(/^27/, '0')

/** Other candidates that share an ID number, email or phone with `c`. */
export function findDuplicates(c, all) {
  return all.filter((o) => {
    if (o.id === c.id || o.purged) return false
    const hits = []
    if (c.id_number && norm(o.id_number) === norm(c.id_number)) hits.push('ID number')
    if (c.email && norm(o.email) === norm(c.email)) hits.push('email')
    if (c.phone && normPhone(o.phone) && normPhone(o.phone) === normPhone(c.phone)) hits.push('phone')
    o._matchOn = hits
    return hits.length > 0
  })
}

export function checksFor(candidateId, checks) {
  const map = {}
  for (const ch of checks) if (ch.candidate_id === candidateId) map[ch.check_key] = ch
  return map
}

/** Verification progress: done = passed or n/a, failed = any problem found. */
export function verificationSummary(candidateId, checks) {
  const m = checksFor(candidateId, checks)
  let done = 0, failed = 0
  for (const c of CHECKS) {
    const s = m[c.key]?.status
    if (s === 'passed' || s === 'na') done++
    if (s === 'failed') failed++
  }
  return { done, failed, total: CHECKS.length }
}

/** Compliance flags for one candidate. */
export function complianceIssues(c, checks, retentionMonths, all = []) {
  if (c.purged) return []
  const out = []
  if (!Number(c.consent_given)) out.push({ level: 'critical', text: 'No POPIA consent recorded' })
  const pooled = Number(c.possible_hire) === 1
  const today = new Date().toISOString().slice(0, 10)
  if (pooled && !Number(c.pool_consent)) out.push({ level: 'warning', text: 'Possible hire: ask if we may keep their CV for future jobs' })
  if (pooled && c.pool_until && c.pool_until < today) out.push({ level: 'serious', text: 'Possible-hire period ended: renew it or remove them' })
  if (CLOSED_STAGES.includes(c.stage) && !(pooled && Number(c.pool_consent) && c.pool_until >= today)) {
    // Possible hires kept with consent are exempt until their keep-until date.
    const due = addMonths(c.updated_at, retentionMonths)
    if (due <= new Date()) out.push({ level: 'serious', text: `Retention period over — purge personal data` })
  }
  if (ACTIVE_STAGES.includes(c.stage)) {
    const stale = addMonths(c.updated_at, retentionMonths)
    if (stale <= new Date()) out.push({ level: 'warning', text: 'No activity for the full retention period' })
  }
  if (['offer', 'hired'].includes(c.stage)) {
    const v = verificationSummary(c.id, checks)
    if (v.failed) out.push({ level: 'critical', text: 'Offer/hire with a failed verification check' })
    else if (v.done < v.total) out.push({ level: 'warning', text: `Offer/hire before all checks done (${v.done}/${v.total})` })
  }
  if (c.id_number && parseSaId(c.id_number)?.valid === false && c.id_type === 'sa_id') {
    out.push({ level: 'serious', text: 'SA ID number does not validate' })
  }
  const sameId = c.id_number ? all.filter((o) => o.id !== c.id && !o.purged && norm(o.id_number) === norm(c.id_number)) : []
  const otherName = sameId.find((o) => norm(o.first_name + o.last_name) !== norm(c.first_name + c.last_name))
  if (otherName) out.push({ level: 'critical', text: `Same ID number as ${otherName.first_name} ${otherName.last_name} — possible identity fraud` })
  else if (sameId.length) out.push({ level: 'warning', text: 'Applied before — check previous application' })
  return out
}

export function addMonths(dateStr, months) {
  const d = new Date(String(dateStr).replace(' ', 'T'))
  d.setMonth(d.getMonth() + Number(months || 12))
  return d
}

// ---- Formatting -----------------------------------------------------------
export const fullName = (c) => (c.purged ? 'Purged record' : `${c.first_name} ${c.last_name}`.trim())
export function fmtDate(s) {
  if (!s) return '—'
  const d = new Date(String(s).replace(' ', 'T'))
  return d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })
}
export function fmtDateTime(s) {
  if (!s) return '—'
  const d = new Date(String(s).replace(' ', 'T'))
  return d.toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
export function daysSince(s) {
  return Math.floor((Date.now() - new Date(String(s).replace(' ', 'T')).getTime()) / 864e5)
}
// ---- Roles. The server decides (api/lib/app.php → ROLE_PERMS) and sends each user their permissions;
// this copy only labels roles and serves demo mode. Keep the two lists the same.
export const ROLE_PERMS = {
  admin: ['stores.all', 'stores.manage', 'users.manage', 'audit.system', 'system'],
  owner: ['stores.all', 'stores.manage', 'users.manage', 'candidates.view', 'candidates.edit', 'candidates.decide', 'candidates.delete',
    'candidates.export', 'vacancies.manage', 'employees.view', 'employees.edit', 'employees.delete', 'employees.import', 'reviews.view',
    'reviews.manage', 'pay.view', 'pay.manage', 'reports.view', 'reports.monthly', 'compliance.view', 'audit.view', 'audit.system',
    'settings.business', 'inbox.manage', 'storage.manage'],
  area_manager: ['candidates.view', 'candidates.edit', 'candidates.decide', 'vacancies.manage', 'employees.view', 'employees.edit',
    'reviews.view', 'reviews.manage', 'reports.view', 'compliance.view'],
  manager: ['candidates.view', 'candidates.edit', 'candidates.decide', 'vacancies.manage', 'employees.view', 'employees.edit',
    'reviews.view', 'reviews.manage', 'reports.view', 'compliance.view'],
  assistant: ['candidates.view', 'candidates.edit'],
  payroll: ['stores.all', 'employees.view', 'pay.view', 'pay.manage', 'reports.monthly'],
}

/** Plain-language role names and what each can do, shown when adding a login. */
export const ROLE_INFO = {
  admin: { label: 'IT support (admin)', short: 'IT support', access: 'Logins, stores, system health. No CVs, staff or pay',
    help: 'Keeps the system running: logins, stores, health checks, maintenance and the security log. Cannot see CVs, staff records, reviews or pay.' },
  owner: { label: 'Owner', short: 'Owner', access: 'Everything, all stores',
    help: 'Everything in every store: hiring, staff, reviews, pay day, reports, Gmail, settings and the full audit log.' },
  area_manager: { label: 'Area manager', short: 'Area manager', access: 'Hiring & staff of chosen stores',
    help: 'Runs several stores: candidates, vacancies, staff and reviews of the stores you tick. No pay, settings or data deletion.' },
  manager: { label: 'Store manager', short: 'Store manager', access: 'Hiring & staff of one store',
    help: 'Runs one store: candidates, vacancies, staff and reviews of that store. No pay, settings, other stores or data deletion.' },
  assistant: { label: 'Store assistant', short: 'Assistant', access: 'Captures CVs for one store',
    help: 'Front counter: adds walk-in CVs, notes and documents for one store. Cannot move candidates on, run checks or see staff.' },
  payroll: { label: 'Payroll / bookkeeper', short: 'Payroll', access: 'Pay day for all stores',
    help: 'Pay day only: staff pay details, bank file and monthly reports for all stores. Cannot see CVs, reviews or settings.' },
}
export const ROLE_ORDER = ['owner', 'area_manager', 'manager', 'assistant', 'payroll', 'admin']
/** Roles tied to stores: one store, or several for an area manager. */
export const ONE_STORE_ROLES = ['manager', 'assistant']

export const permsOf = (user) => user?.perms || ROLE_PERMS[user?.role] || []

export const fmtSize = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`)
export const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ')

// ---- Location & travel --------------------------------------------------
export const TRANSPORT = [
  { key: 'own_car', label: 'Own car' },
  { key: 'minibus_taxi', label: 'Minibus taxi' },
  { key: 'bus', label: 'Bus (Rea Vaya, Metrobus, Putco…)' },
  { key: 'train', label: 'Train (Metrorail / Gautrain)' },
  { key: 'lift_club', label: 'Lift club / gets a lift' },
  { key: 'walk', label: 'Walks' },
  { key: 'bicycle', label: 'Bicycle' },
  { key: 'motorbike', label: 'Motorbike / scooter' },
  { key: 'ehailing', label: 'Uber / Bolt' },
  { key: 'company', label: 'Company transport' },
]
export const transportLabel = (k) => TRANSPORT.find((t) => t.key === k)?.label ?? 'Not recorded'
// Modes that depend on someone else's timetable, so early opening / late closing is a risk.
const TIMETABLED = ['minibus_taxi', 'bus', 'train', 'lift_club', 'walk']

export const LICENCES = [
  { key: '', label: 'Not recorded' }, { key: 'none', label: 'No licence' }, { key: 'learner', label: 'Learner’s' },
  { key: 'A', label: 'Code A (motorbike)' }, { key: 'B', label: 'Code B (car)' }, { key: 'EB', label: 'Code EB (car + trailer)' },
  { key: 'C1', label: 'Code C1 (light truck)' }, { key: 'EC', label: 'Code EC (heavy truck)' },
]
const LICENCE_RANK = { '': -1, none: 0, learner: 0, A: 1, B: 2, EB: 3, C1: 3, EC: 4 }
export const AVAILABILITY = [
  { key: '', label: 'Not recorded' }, { key: 'full_time', label: 'Full-time' }, { key: 'part_time', label: 'Part-time' },
  { key: 'weekends', label: 'Weekends only' }, { key: 'flexible', label: 'Flexible / any shift' },
]
export const LATE_OK = [
  { key: '', label: 'Not asked' }, { key: 'yes', label: 'Yes, can get home safely' },
  { key: 'needs_transport', label: 'Only if transport is arranged' }, { key: 'no', label: 'No' },
]
export const optLabel = (list, k) => list.find((o) => o.key === k)?.label ?? k

const toMin = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null }

/**
 * Practical travel risks for this candidate in this vacancy. These are prompts for a conversation,
 * not reasons to reject. Treating "no car" as a reason to turn someone down is not fair unless
 * the job really needs one.
 */
export function logisticsFlags(c, vacancy) {
  const out = []
  if (!c.transport) return [{ level: 'warning', text: 'Travel to work not discussed yet' }]
  const timetabled = TIMETABLED.includes(c.transport)
  const start = toMin(vacancy?.shift_start), end = toMin(vacancy?.shift_end)
  if (timetabled && end !== null && end >= 18 * 60) {
    out.push({ level: c.late_shift_ok === 'yes' ? 'warning' : 'serious', text: `Shift ends ${vacancy.shift_end}. Check they can get home safely by ${transportLabel(c.transport).toLowerCase()}` })
  }
  if (timetabled && start !== null && start <= 7 * 60) {
    out.push({ level: 'warning', text: `Shift starts ${vacancy.shift_start}. Check the first ${transportLabel(c.transport).toLowerCase()} gets them there in time` })
  }
  if (c.late_shift_ok === 'no' && end !== null && end >= 18 * 60) out.push({ level: 'serious', text: 'Said they cannot work late, but this role closes late' })
  if (c.late_shift_ok === 'needs_transport') out.push({ level: 'warning', text: 'Needs transport arranged for late shifts' })
  if (Number(c.commute_minutes) >= 90) out.push({ level: 'serious', text: `${c.commute_minutes} min each way, a high risk of lateness and leaving` })
  else if (Number(c.commute_minutes) >= 60) out.push({ level: 'warning', text: `${c.commute_minutes} min each way` })
  if (vacancy?.salary && c.transport_cost) {
    const pct = Math.round((c.transport_cost / vacancy.salary) * 100)
    if (pct >= 20) out.push({ level: pct >= 30 ? 'serious' : 'warning', text: `Transport is about ${pct}% of the salary (R${c.transport_cost} of R${vacancy.salary})` })
  }
  if (vacancy?.weekends && c.availability === 'part_time') out.push({ level: 'warning', text: 'Role includes weekends. Confirm part-time hours fit' })
  if (vacancy?.licence_required && vacancy.licence_required !== 'none' && (LICENCE_RANK[c.licence] ?? -1) < (LICENCE_RANK[vacancy.licence_required] ?? 0)) {
    out.push({ level: 'serious', text: `Role needs a ${optLabel(LICENCES, vacancy.licence_required)} licence` })
  }
  return out
}

// ---- Analytics helpers --------------------------------------------------
export const parseDate = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null)
export const daysBetween = (a, b) => (a && b ? Math.max(0, Math.round((parseDate(b) - parseDate(a)) / 864e5)) : null)
export const median = (xs) => {
  const v = xs.filter((x) => x !== null && Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}
export const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0)

// ---- CSV ----------------------------------------------------------------
/** Builds a CSV that Excel opens correctly (UTF-8 BOM, quoted cells, formula-injection guard). */
export function toCsv(rows, columns) {
  const cell = (v) => {
    let s = v === null || v === undefined ? '' : String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // stops a cell like =HYPERLINK(...) running in Excel
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = columns.map((c) => cell(c.label)).join(',')
  const body = rows.map((r) => columns.map((c) => cell(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(','))
  return '﻿' + [head, ...body].join('\r\n')
}
export function downloadFile(name, content, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// ---- Employees & reviews ------------------------------------------------
export const REVIEW_CRITERIA = [
  { key: 'attendance', label: 'Attendance & punctuality' },
  { key: 'customer_service', label: 'Customer service' },
  { key: 'sales', label: 'Sales / buying targets' },
  { key: 'accuracy', label: 'Cash, stock & paperwork accuracy' },
  { key: 'procedures', label: 'Follows procedures & compliance' },
  { key: 'teamwork', label: 'Teamwork & attitude' },
]
export const REVIEW_TYPES = [
  { key: 'probation', label: 'Probation review' }, { key: 'regular', label: 'Regular review' },
  { key: 'annual', label: 'Annual review' }, { key: 'ad_hoc', label: 'Check-in / ad hoc' },
]
export const EMP_STATUS = [
  { key: 'probation', label: 'On probation' }, { key: 'active', label: 'Active' },
  { key: 'notice', label: 'Serving notice' }, { key: 'left', label: 'Left' },
]

export const employeeName = (e) => `${e.first_name} ${e.last_name}`.trim()

/** When is this employee's next review due? Probation: 3 months after start. Otherwise the review cycle after the last review. */
export function reviewDue(e, reviews, cycleMonths = 6) {
  if (e.status === 'left') return null
  const mine = reviews.filter((r) => r.employee_id === e.id).sort((a, b) => b.review_date.localeCompare(a.review_date))
  const last = mine[0]
  let due
  if (last?.next_review) due = parseDate(last.next_review)
  else if (last) due = addMonths(last.review_date, cycleMonths)
  else if (e.start_date) due = addMonths(e.start_date, e.status === 'probation' ? 3 : cycleMonths)
  else due = new Date()
  const days = Math.round((due - new Date()) / 864e5)
  return { due, days, last, overdue: days < 0, soon: days >= 0 && days <= 14 }
}

export const scoreLabel = (n) => (n == null ? '—' : Number(n) >= 4.5 ? 'Excellent' : Number(n) >= 3.5 ? 'Good' : Number(n) >= 2.5 ? 'Meets some' : 'Needs support')

/** Auto-review stored as JSON text on the candidate. */
export function autoReview(c) {
  if (!c?.auto_review) return null
  try { return typeof c.auto_review === 'string' ? JSON.parse(c.auto_review) : c.auto_review } catch { return null }
}
export const FIT = {
  strong: { label: 'Strong match', level: 'good' },
  possible: { label: 'Possible match', level: 'warning' },
  weak: { label: 'Weak match', level: 'serious' },
  unknown: { label: 'Review manually', level: 'warning' },
}

// ---- Calendar items (meetings + automatic dates) -----------------------------------------
import { payDate as _payDate, specialDays as _specialDays } from './bible.js'
export const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const EVENT_KINDS = [
  { key: 'meeting', label: 'Meeting' }, { key: 'interview', label: 'Interview' }, { key: 'review', label: 'Staff review' },
  { key: 'personal', label: 'Personal' }, { key: 'other', label: 'Other' },
]

/** Everything for the calendar between two dates: her events plus pay days, report days, holidays, reviews and closing dates. */
export function calendarItems(d, from, to) {
  const out = []
  const inRange = (s) => s >= isoDate(from) && s <= isoDate(to)
  for (const e of d.events || []) {
    const day = e.starts_at.slice(0, 10)
    if (inRange(day)) out.push({ date: day, time: Number(e.all_day) ? '' : e.starts_at.slice(11, 16), end: e.ends_at ? e.ends_at.slice(11, 16) : '', title: e.title, kind: e.kind, event: e })
  }
  const rule = d.schedule?.pay_day_rule || 'day:25'
  for (let y = from.getFullYear(); y <= to.getFullYear(); y++) {
    const { holidays, occasions } = _specialDays(y)
    for (const [day, name] of Object.entries(holidays)) if (inRange(day)) out.push({ date: day, title: name, kind: 'holiday' })
    for (const [day, name] of Object.entries(occasions)) if (inRange(day) && !['First day of winter', 'First day of spring'].includes(name)) out.push({ date: day, title: name, kind: 'occasion' })
  }
  if (d.can?.('pay.view') || d.isOwner) {
    for (let m = new Date(from.getFullYear(), from.getMonth(), 1); m <= to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const pd = isoDate(_payDate(m.getFullYear(), m.getMonth(), rule))
      if (inRange(pd)) out.push({ date: pd, title: 'Pay day', kind: 'pay', link: 'payday' })
      const last = isoDate(new Date(m.getFullYear(), m.getMonth() + 1, 0))
      if (inRange(last)) out.push({ date: last, title: 'Monthly report', kind: 'report', link: 'reports' })
    }
  }
  for (const e of d.employees || []) {
    const due = reviewDue(e, d.reviews || [], d.settings?.review_cycle_months || 6)
    if (due && inRange(isoDate(due.due))) out.push({ date: isoDate(due.due), title: `Review: ${employeeName(e)}`, kind: 'review', link: `employees/${e.id}` })
  }
  for (const v of d.vacancies || []) {
    if (v.status === 'open' && v.closing_date && inRange(v.closing_date)) out.push({ date: v.closing_date, title: `Closes: ${v.title}`, kind: 'closing', link: 'vacancies' })
  }
  return out.sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')))
}

export const rand = (cents) => (cents == null ? '—' : `R ${(cents / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
export const PAY_KINDS = [
  { key: 'bonus', label: 'Bonus', sign: 1 }, { key: 'incentive', label: 'Incentive', sign: 1 }, { key: 'commission', label: 'Commission', sign: 1 },
  { key: 'overtime', label: 'Overtime', sign: 1 }, { key: 'expense', label: 'Expense refund', sign: 1 },
  { key: 'deduction', label: 'Deduction', sign: -1 }, { key: 'advance', label: 'Advance repayment', sign: -1 },
  { key: 'paye', label: 'PAYE (tax)', sign: -1, byLaw: true }, { key: 'uif', label: 'UIF', sign: -1, byLaw: true },
]
// Universal branch codes of the main SA banks (staff should still confirm theirs).
export const BANKS = [
  { name: 'ABSA', branch: '632005', url: 'https://www.absa.co.za' }, { name: 'African Bank', branch: '430000', url: 'https://www.africanbank.co.za' },
  { name: 'Capitec', branch: '470010', url: 'https://www.capitecbank.co.za' }, { name: 'Discovery Bank', branch: '679000', url: 'https://www.discovery.co.za/bank' },
  { name: 'FNB', branch: '250655', url: 'https://www.fnb.co.za' }, { name: 'Investec', branch: '580105', url: 'https://www.investec.com' },
  { name: 'Nedbank', branch: '198765', url: 'https://www.nedbank.co.za' }, { name: 'Standard Bank', branch: '051001', url: 'https://www.standardbank.co.za' },
  { name: 'TymeBank', branch: '678910', url: 'https://www.tymebank.co.za' }, { name: 'Other', branch: '', url: '' },
]
