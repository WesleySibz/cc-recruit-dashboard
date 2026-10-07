// Reads .xlsx and .csv files in the browser with no third-party library.
// An .xlsx file is a ZIP of XML parts; the ZIP is unpacked with the browser's built-in
// DecompressionStream, and dates are recognised from the cell's number format.

export async function readSpreadsheet(file) {
  const name = file.name.toLowerCase()
  if (name.endsWith('.csv') || name.endsWith('.txt')) return { sheets: [{ name: file.name, rows: parseCsv(await file.text()) }] }
  if (name.endsWith('.xls')) throw new Error('Old .xls files are not supported. In Excel choose File → Save As → Excel Workbook (.xlsx) or CSV, then try again.')
  if (!name.endsWith('.xlsx') && !name.endsWith('.xlsm')) throw new Error('Choose an Excel (.xlsx) or CSV file')
  return readXlsx(await file.arrayBuffer())
}

// ---------------------------------------------------------------- CSV
export function parseCsv(text) {
  text = text.replace(/^﻿/, '')
  const firstLine = text.split(/\r?\n/, 1)[0] || ''
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ','
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

// ---------------------------------------------------------------- ZIP
async function unzip(buf) {
  const dv = new DataView(buf), bytes = new Uint8Array(buf)
  let eocd = -1
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('This file is not a valid Excel workbook')
  const count = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const files = new Map()
  const dec = new TextDecoder()
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true)
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen))
    files.set(name, { method, csize, local })
    p += 46 + nameLen + extraLen + commentLen
  }
  return async (name) => {
    const f = files.get(name)
    if (!f) return null
    const start = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true)
    const data = bytes.subarray(start, start + f.csize)
    if (f.method === 0) return dec.decode(data)
    if (f.method !== 8) throw new Error('Unsupported compression in workbook')
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Response(stream).text()
  }
}

// ---------------------------------------------------------------- XLSX
const xml = (s) => new DOMParser().parseFromString(s, 'application/xml')
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57])

async function readXlsx(buf) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to read Excel files. Save the sheet as CSV instead.')
  const get = await unzip(buf)
  const wb = xml((await get('xl/workbook.xml')) || '')
  const rels = xml((await get('xl/_rels/workbook.xml.rels')) || '<Relationships/>')
  const relMap = {}
  for (const r of rels.getElementsByTagName('Relationship')) relMap[r.getAttribute('Id')] = r.getAttribute('Target')
  const date1904 = wb.getElementsByTagName('workbookPr')[0]?.getAttribute('date1904') === '1'

  const shared = []
  const ss = await get('xl/sharedStrings.xml')
  if (ss) for (const si of xml(ss).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''))

  // Which style indexes are dates?
  const dateStyles = new Set()
  const st = await get('xl/styles.xml')
  if (st) {
    const sx = xml(st), custom = {}
    for (const nf of sx.getElementsByTagName('numFmt')) custom[nf.getAttribute('numFmtId')] = nf.getAttribute('formatCode') || ''
    const xfs = sx.getElementsByTagName('cellXfs')[0]
    if (xfs) [...xfs.getElementsByTagName('xf')].forEach((xf, i) => {
      const id = Number(xf.getAttribute('numFmtId'))
      const code = (custom[id] || '').replace(/"[^"]*"|\[[^\]]*\]/g, '')
      if (BUILTIN_DATE_FORMATS.has(id) || /[dy]/i.test(code) || (/m/i.test(code) && !/[h:s0#]/i.test(code))) dateStyles.add(i)
    })
  }

  const sheets = []
  for (const s of wb.getElementsByTagName('sheet')) {
    let target = relMap[s.getAttribute('r:id')] || ''
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '')
    const text = await get(target)
    if (!text) continue
    const rows = []
    for (const r of xml(text).getElementsByTagName('row')) {
      const ri = Number(r.getAttribute('r')) - 1
      const out = []
      for (const c of r.getElementsByTagName('c')) {
        const ref = c.getAttribute('r') || ''
        const col = colIndex(ref.replace(/\d+/g, ''))
        const t = c.getAttribute('t')
        const v = c.getElementsByTagName('v')[0]?.textContent ?? ''
        let val
        if (t === 's') val = shared[Number(v)] ?? ''
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('')
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE'
        else if (t === 'str' || t === 'e') val = v
        else if (v !== '' && dateStyles.has(Number(c.getAttribute('s') || 0))) val = serialToDate(Number(v), date1904)
        else val = v
        out[col >= 0 ? col : out.length] = val
      }
      rows[ri] = Array.from(out, (x) => x ?? '')
    }
    // Keep blank rows so row numbers in the preview match what Excel shows.
    sheets.push({ name: s.getAttribute('name'), rows: Array.from(rows, (r) => r || []) })
  }
  if (!sheets.length) throw new Error('No sheets found in this workbook')
  return { sheets }
}

function colIndex(letters) {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function serialToDate(serial, date1904) {
  if (!Number.isFinite(serial)) return ''
  const ms = (serial - (date1904 ? 24107 : 25569)) * 86400000
  return new Date(Math.round(ms)).toISOString().slice(0, 10)
}

/** Turns typed dates ("01/03/2024", "1 March 2024", "2024-03-01") into YYYY-MM-DD. Day-first, as used in South Africa. */
export function normaliseDate(v) {
  const s = String(v ?? '').trim()
  if (!s) return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  if (/^\d{5}$/.test(s)) return serialToDate(Number(s), false) // a date Excel exported as a number
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
