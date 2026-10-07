import { useState } from 'react'
import { useData } from '../App.jsx'
import { fmtDate, LICENCES, optLabel } from '../lib.js'
import { Icon, Modal, useToast } from './ui.jsx'

// Where to advertise in South Africa, and how applications come back:
//  • "link"  → put the apply link in the ad; applicants land straight in the dashboard (source tracked)
//  • "email" → the board emails applications to her Gmail; the CV inbox picks them up
export const BOARDS = [
  { key: 'whatsapp', name: 'WhatsApp', cost: 'Free', how: 'link', note: 'Share to groups or your status.', share: (u, t) => `https://wa.me/?text=${encodeURIComponent(`${t}\n\nApply here: ${u}`)}` },
  { key: 'facebook', name: 'Facebook', cost: 'Free', how: 'link', note: 'Post on the store page or local community and job groups.', share: (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}` },
  { key: 'linkedin', name: 'LinkedIn', cost: 'Free post', how: 'link', note: 'Share as a post. For a LinkedIn job listing, choose to receive applicants on your website and paste this link.', share: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(u)}` },
  { key: 'indeed', name: 'Indeed', cost: 'Free listing (paid boosts optional)', how: 'both', note: 'Applications are emailed to your Gmail and imported automatically. You can also add the apply link to the description.', open: 'https://employers.indeed.com' },
  { key: 'sayouth', name: 'SA Youth', cost: 'Free', how: 'link', note: 'Government-backed youth hiring network. Good for entry-level retail roles.', open: 'https://sayouth.mobi' },
  { key: 'essa', name: 'Dept of Labour (ESSA)', cost: 'Free', how: 'link', note: 'The Department of Labour’s free jobs database.', open: 'https://essa.labour.gov.za' },
  { key: 'gumtree', name: 'Gumtree', cost: 'Free or small fee', how: 'both', note: 'Replies come to your email. Put the apply link in the ad.', open: 'https://www.gumtree.co.za' },
  { key: 'pnet', name: 'PNet', cost: 'Paid', how: 'email', note: 'Set the application email to your Gmail. Applications are imported automatically.', open: 'https://www.pnet.co.za' },
  { key: 'careers24', name: 'Careers24', cost: 'Paid', how: 'email', note: 'Set the application email to your Gmail.', open: 'https://www.careers24.com' },
  { key: 'careerjunction', name: 'CareerJunction', cost: 'Paid', how: 'email', note: 'Set the application email to your Gmail.', open: 'https://www.careerjunction.co.za' },
  { key: 'poster', name: 'In-store poster', cost: 'Free', how: 'link', note: 'Print the link (or turn it into a QR code) for the shop window.' },
  { key: 'site', name: 'Store website', cost: 'Free', how: 'link', note: 'Add the link to her store page on the Cash Converters site, if head office allows.' },
]

export const applyLink = (vacancyId, src) => {
  const u = new URL('apply.html', window.location.href)
  if (vacancyId) u.searchParams.set('job', vacancyId)
  if (src) u.searchParams.set('src', src)
  return u.href
}

export default function Advertise({ v, onClose }) {
  const d = useData()
  const toast = useToast()
  const [shown, setShown] = useState('free')
  const copy = (text, what) => { navigator.clipboard?.writeText(text); toast(`${what} copied`) }
  const store = d.storeName(v.store_id)
  const ad = `${v.title} at Cash Converters ${store}\n${v.employment_type}${v.shift_start ? ` · ${v.shift_start}–${v.shift_end}${Number(v.weekends) ? ', incl. weekends' : ''}` : ''}${v.licence_required ? ` · ${optLabel(LICENCES, v.licence_required)} licence needed` : ''}${v.closing_date ? `\nCloses ${fmtDate(v.closing_date)}` : ''}\n\n${v.description || ''}`
  const list = BOARDS.filter((b) => (shown === 'free' ? !/^Paid/.test(b.cost) : true))
  return (
    <Modal title={`Advertise: ${v.title}`} onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
      <div className="help-box stack" style={{ gap: 8 }}>
        <b>How applications reach you</b>
        <span className="small">Every link below opens your <b>Apply page</b>. The applicant uploads a CV, and it lands straight in Candidates, already labelled with where they saw the ad.
          Boards that email applications (Indeed, PNet, Careers24, CareerJunction, Gumtree) are picked up through your Gmail connection.</span>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <div className="spread"><h3>Advert text</h3><button className="btn sm" onClick={() => copy(ad, 'Advert')}><Icon name="copy" />Copy</button></div>
        <pre className="ad-text">{ad}</pre>
      </div>
      <div className="seg" role="tablist">
        <button className={shown === 'free' ? 'on' : ''} onClick={() => setShown('free')}>Free places</button>
        <button className={shown === 'all' ? 'on' : ''} onClick={() => setShown('all')}>All, including paid</button>
      </div>
      <div className="board-list">
        {list.map((b) => {
          const link = applyLink(v.id, b.key)
          return (
            <div key={b.key} className="board">
              <div className="board-head"><b>{b.name}</b><span className={`badge ${/Free/.test(b.cost) ? 'good' : ''}`}>{b.cost}</span></div>
              <span className="small muted">{b.note}</span>
              <div className="row" style={{ gap: 6 }}>
                {b.how !== 'email' && <button className="btn sm" onClick={() => copy(link, `${b.name} link`)}><Icon name="copy" />Copy apply link</button>}
                {b.share && <a className="btn sm primary" href={b.share(link, ad)} target="_blank" rel="noopener">Share on {b.name}</a>}
                {b.open && <a className="btn sm" href={b.open} target="_blank" rel="noopener">Open {b.name}</a>}
              </div>
            </div>
          )
        })}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Reports → “Which sources work” shows which of these brings applicants you actually hire.</p>
    </Modal>
  )
}

/** Settings card: the public Apply page and job-board email handling. */
export function JobBoardSettings({ api }) {
  const d = useData()
  const toast = useToast()
  const [on, setOn] = useState(d.apply?.enabled ?? true)
  const [boards, setBoards] = useState(d.apply?.jobboards ?? true)
  const link = applyLink(null, null)
  const save = async (patch) => { await api.post('apply_settings_save', patch); await d.reload(); toast('Saved') }
  return (
    <div className="card">
      <div className="card-head"><div><h2>Job boards &amp; Apply page</h2><p className="small muted" style={{ margin: '2px 0 0' }}>Get CVs from LinkedIn, Indeed, Facebook, WhatsApp and others straight into Candidates</p></div></div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <label className="check-line"><input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); save({ apply_enabled: e.target.checked ? 1 : 0 }) }} />
          <span><b>Accept online applications</b> on your Apply page. It lists your open jobs, and applicants upload their CV with POPIA consent.</span></label>
        <div className="row"><input readOnly value={link} className="mono small" style={{ flex: 1 }} onFocus={(e) => e.target.select()} />
          <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(link); toast('Link copied') }}><Icon name="copy" />Copy</button>
          <a className="btn sm" href={link} target="_blank" rel="noopener">Open</a></div>
        <label className="check-line"><input type="checkbox" checked={boards} onChange={(e) => { setBoards(e.target.checked); save({ inbox_jobboards: e.target.checked ? 1 : 0 }) }} />
          <span><b>Import job-board emails</b> from Indeed, LinkedIn, PNet, Careers24, CareerJunction and Gumtree, even when the CV is only a link. The candidate is created with the board as source and the link saved in their notes.</span></label>
        <p className="small muted" style={{ margin: 0 }}>To advertise a job, open <b>Vacancies</b> and press <b>Advertise</b> on the job. LinkedIn and Indeed only let paid hiring-software partners connect directly, so these free routes are the way in.</p>
      </div>
    </div>
  )
}
