import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useData } from '../App.jsx'
import { fmtSize } from '../lib.js'
import { Icon, LevelBadge, HelpTip, useToast } from './ui.jsx'

// Archive to laptop: the installed app (Edge/Chrome on the laptop) writes old files into a folder the
// owner picks once, re-reads each file and checks its SHA-256 fingerprint, and only then asks the
// server to delete its copy. Other browsers get a ZIP download plus a manual "I've saved it" step.

const canPickFolder = typeof window !== 'undefined' && 'showDirectoryPicker' in window

// ---- remembered folder handle (IndexedDB; per device)
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open('cc-recruit', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('kv')
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
})
async function kv(key, value) {
  const db = await idb()
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', value === undefined ? 'readonly' : 'readwrite')
    const req = value === undefined ? tx.objectStore('kv').get(key) : tx.objectStore('kv').put(value, key)
    req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error)
  })
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
const sha256 = async (blob) => hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))
const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 80) || 'file'

export default function StorageCard() {
  const d = useData()
  const toast = useToast()
  const [stats, setStats] = useState(null)
  const [folder, setFolder] = useState(null)
  const [olderThan, setOlderThan] = useState(30)
  const [allow, setAllow] = useState(d.settings.storage_allowance_gb ?? 10)
  const [threshold, setThreshold] = useState(d.settings.storage_threshold ?? 50)
  const [progress, setProgress] = useState(null)
  const [zipPending, setZipPending] = useState(null)
  const [err, setErr] = useState('')

  const load = () => api.get('storage_stats').then(setStats).catch((e) => setErr(e.message))
  useEffect(() => { load(); if (canPickFolder) kv('backupFolder').then((h) => h && setFolder(h)).catch(() => {}) }, [])

  const saveLimits = async () => {
    await api.post('settings_save', { storage_allowance_gb: allow, storage_threshold: threshold }); await d.reload(); await load(); toast('Storage settings saved')
  }
  const pick = async () => {
    try { const h = await window.showDirectoryPicker({ id: 'cc-recruit-backup', mode: 'readwrite' }); await kv('backupFolder', h); setFolder(h); d.savePrefs({ backupChosen: true }) }
    catch (e) { if (e.name !== 'AbortError') setErr(e.message) }
  }

  const fetchFile = async (f) => {
    const res = await fetch(api.docUrl({ id: f.id, url: f.url }), { credentials: 'same-origin' })
    if (!res.ok) throw new Error(`Could not download ${f.original_name}`)
    return res.blob()
  }
  const pathFor = (f) => [safe(d.storeName(f.store_id)), safe(`${f.last_name} ${f.first_name} (C${f.candidate_id})`), safe(`${f.uploaded_at.slice(0, 10)} ${f.original_name}`)]

  const archiveToFolder = async () => {
    setErr('')
    if ((await folder.requestPermission({ mode: 'readwrite' })) !== 'granted') return setErr('Permission to write to the folder was not given')
    const { files } = await api.get('archive_list', { older_than_days: olderThan })
    if (!files.length) return toast('No files old enough to archive')
    const verified = [], index = ['Store,Candidate,Ref,Type,File,Uploaded,Size,SHA-256']
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      setProgress({ done: i, total: files.length, name: f.original_name })
      try {
        const blob = await fetchFile(f)
        if ((await sha256(blob)) !== f.sha256) throw new Error('fingerprint mismatch on download')
        const [store, person, name] = pathFor(f)
        let dir = await folder.getDirectoryHandle('Recruitment Desk archive', { create: true })
        dir = await (await dir.getDirectoryHandle(store, { create: true })).getDirectoryHandle(person, { create: true })
        const fh = await dir.getFileHandle(name, { create: true })
        const w = await fh.createWritable(); await w.write(blob); await w.close()
        if ((await sha256(await fh.getFile())) !== f.sha256) throw new Error('fingerprint mismatch after saving')
        verified.push({ id: f.id, sha256: f.sha256 })
        index.push([store, person, `C${f.candidate_id}`, f.kind, name, f.uploaded_at, f.size, f.sha256].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','))
      } catch (e) { setErr(`Stopped at ${f.original_name}: ${e.message}. Nothing was deleted for files that were not verified.`); break }
    }
    if (verified.length) {
      const root = await folder.getDirectoryHandle('Recruitment Desk archive', { create: true })
      const ih = await root.getFileHandle(`archive-index-${new Date().toISOString().slice(0, 10)}.csv`, { create: true })
      const w = await ih.createWritable(); await w.write('﻿' + index.join('\r\n')); await w.close()
      const r = await api.post('archive_confirm', { items: verified })
      toast(`Archived ${r.archived} files (${fmtSize(r.bytes)}) to the laptop`)
    }
    setProgress(null); load()
  }

  const archiveAsZip = async () => {
    setErr('')
    const { files } = await api.get('archive_list', { older_than_days: olderThan })
    if (!files.length) return toast('No files old enough to archive')
    const entries = [], verified = []
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      setProgress({ done: i, total: files.length, name: f.original_name })
      const blob = await fetchFile(f)
      if ((await sha256(blob)) !== f.sha256) { setErr(`${f.original_name} did not match its fingerprint and was left on the server`); continue }
      entries.push({ name: pathFor(f).join('/'), data: new Uint8Array(await blob.arrayBuffer()) })
      verified.push({ id: f.id, sha256: f.sha256 })
    }
    const zip = makeZip(entries)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(zip); a.download = `recruitment-desk-archive-${new Date().toISOString().slice(0, 10)}.zip`; a.click()
    setProgress(null)
    setZipPending({ verified, size: zip.size })
  }
  const confirmZip = async () => {
    const r = await api.post('archive_confirm', { items: zipPending.verified })
    setZipPending(null); toast(`Freed ${fmtSize(r.bytes)} on the server`); load()
  }

  if (!stats) return <div className="card card-pad muted">{err || 'Loading storage…'}</div>
  const pct = Math.min(100, stats.percent)
  const level = pct >= stats.threshold ? (pct >= 85 ? 'critical' : 'warning') : 'good'
  return (
    <div className="card" id="storage">
      <div className="card-head">
        <div><h2>Storage &amp; archive to laptop<HelpTip topic="storage" /></h2><p className="small muted" style={{ margin: '2px 0 0' }}>When the dashboard reaches {stats.threshold}% of its space, move older CVs onto the laptop</p></div>
        <LevelBadge level={level}>{stats.percent}% used</LevelBadge>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <div>
          <div className="meter"><i className={level} style={{ width: `${pct}%` }} /><b style={{ left: `${stats.threshold}%` }} title={`Archive point: ${stats.threshold}%`} /></div>
          <div className="spread small muted" style={{ marginTop: 6 }}>
            <span>{fmtSize(stats.used_bytes)} of {stats.allowance_gb} GB · {stats.files} files on the server</span>
            <span>{stats.archived_files} files ({fmtSize(stats.archived_bytes)}) already on the laptop</span>
          </div>
        </div>
        <div className="form-grid">
          <label className="field">Space set aside for the dashboard (GB) <span className="hint">Hostinger Premium has 100 GB in total, shared with your websites and email</span>
            <input type="number" min="0.5" step="0.5" value={allow} onChange={(e) => setAllow(e.target.value)} /></label>
          <label className="field">Archive point (%)
            <input type="number" min="10" max="95" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
          <button className="btn sm" style={{ justifySelf: 'start' }} onClick={saveLimits}>Save</button>
        </div>

        <div className="help-box">
          <h3 style={{ margin: '0 0 6px' }}>Move older CVs to this laptop and your free cloud storage</h3>
          <p className="small" style={{ margin: '0 0 10px' }}>
            Tip: choose a folder inside <b>OneDrive</b> (5 GB free, built into Windows) or <b>Google Drive</b> (15 GB free with her Gmail, using the free “Drive for desktop” app).
            Archived CVs then also go to the cloud and to her other devices automatically. In OneDrive, right-click the folder and choose <b>Free up space</b> to keep the files in the cloud only.
          </p>
          {canPickFolder ? (
            <div className="stack" style={{ gap: 10 }}>
              <div className="row">
                <button className="btn" onClick={pick}><Icon name="file" />{folder ? 'Change folder' : 'Choose backup folder'}</button>
                <span className="small">{folder ? <>Saving to <b>{folder.name}</b> on this computer</> : 'Pick a folder on the laptop'}</span>
              </div>
              <div className="row">
                <label className="small">Files older than <select value={olderThan} onChange={(e) => setOlderThan(Number(e.target.value))} style={{ width: 'auto', display: 'inline-block' }}>
                  {[30, 90, 180, 365].map((n) => <option key={n} value={n}>{n} days</option>)}</select></label>
                <button className="btn primary" disabled={!folder || !!progress} onClick={archiveToFolder}>Archive to laptop now</button>
              </div>
            </div>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>This browser can’t save into a folder directly. Use the installed app in Edge or Chrome on the laptop for one-click archiving, or download a ZIP here.</p>
              <div className="row">
                <label className="small">Files older than <select value={olderThan} onChange={(e) => setOlderThan(Number(e.target.value))} style={{ width: 'auto', display: 'inline-block' }}>
                  {[30, 90, 180, 365].map((n) => <option key={n} value={n}>{n} days</option>)}</select></label>
                <button className="btn" disabled={!!progress} onClick={archiveAsZip}><Icon name="download" />Download ZIP</button>
              </div>
            </div>
          )}
          {progress && <p className="small" style={{ margin: '8px 0 0' }}>Copying {progress.done + 1} of {progress.total}: {progress.name}…</p>}
          {zipPending && (
            <div className="alert warning" style={{ marginTop: 10 }}><Icon name="alert" /><span className="grow">
              The ZIP ({fmtSize(zipPending.size)}) is downloading. <b>Open it to check</b> before freeing space. The {zipPending.verified.length} files will then be deleted from the server.</span>
              <button className="btn sm" onClick={confirmZip}>I’ve saved it, free up space</button></div>
          )}
          <p className="small muted" style={{ margin: '8px 0 0' }}>Each file is checked against its fingerprint after saving. A file is removed from the server only if the laptop copy matches exactly.
            Archived CVs show as “Archived” on the candidate. The laptop copy is still personal information under POPIA, so keep the laptop password-protected.</p>
        </div>
        {err && <div className="error" role="alert">{err}</div>}
      </div>
    </div>
  )
}

// Minimal ZIP writer (stored, no compression; CVs are already compressed formats).
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function makeZip(entries) {
  const enc = new TextEncoder(), parts = [], central = []
  let offset = 0
  for (const e of entries) {
    const name = enc.encode(e.name), crc = crc32(e.data)
    const h = new DataView(new ArrayBuffer(30))
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true)
    h.setUint32(18, e.data.length, true); h.setUint32(22, e.data.length, true); h.setUint16(26, name.length, true)
    parts.push(h.buffer, name, e.data)
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true)
    c.setUint32(20, e.data.length, true); c.setUint32(24, e.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true)
    central.push(c.buffer, name)
    offset += 30 + name.length + e.data.length
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true)
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' })
}
