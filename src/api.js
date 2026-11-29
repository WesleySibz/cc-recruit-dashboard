import { demo } from './demo.js'

// All calls go to api/index.php?r=<route>. If the PHP API isn't there (local preview,
// or the site was uploaded without the api folder), the app switches to demo mode.
const BASE = 'api/index.php'
let mode = null // 'live' | 'demo'

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

// Sample data only on this computer (npm run dev / preview). On the real domain a missing
// server is an error, never fake records. The desktop app (VITE_DESKTOP) runs on 127.0.0.1
// with real data, so it never falls back to sample data either.
const LOCAL = !import.meta.env.VITE_DESKTOP && ['localhost', '127.0.0.1', ''].includes(window.location.hostname)

async function detect() {
  if (mode) return mode
  try {
    const res = await fetch(`${BASE}?r=health`, { credentials: 'same-origin' })
    const data = res.ok ? await res.json() : null
    if (data?.ok) mode = 'live'
    else if (LOCAL) mode = 'demo'
    else throw new ApiError('The server is not answering. Check your internet connection and try again.', 0)
  } catch (e) {
    if (!LOCAL) throw e instanceof ApiError ? e : new ApiError('Can’t reach the server. Check your internet connection and try again.', 0)
    mode = 'demo'
  }
  return mode
}

export const isDemo = () => mode === 'demo'

async function call(route, { method = 'GET', params = {}, body } = {}) {
  if ((await detect()) === 'demo') return demo(route, { method, params, body })
  const qs = new URLSearchParams({ r: route, ...params }).toString()
  const headers = { 'X-CC-Request': '1' }
  let payload
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(`${BASE}?${qs}`, { method, headers, body: payload, credentials: 'same-origin' })
  let data = null
  try { data = await res.json() } catch { /* non-JSON */ }
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status)
  return data
}

export const api = {
  get: (route, params) => call(route, { params }),
  post: (route, body, params) => call(route, { method: 'POST', body, params }),
  upload(candidateId, kind, file) {
    const fd = new FormData()
    fd.append('candidate_id', candidateId)
    fd.append('kind', kind)
    fd.append('file', file)
    return call('upload', { method: 'POST', body: fd })
  },
  docUrl: (doc) => (isDemo() ? doc.url : `${BASE}?r=doc&id=${doc.id}`),
  exportUrl: (id) => `${BASE}?r=export&id=${id}`,
}
