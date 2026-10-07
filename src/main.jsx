// Fonts are bundled with the app (no Google Fonts request: faster, and visitors aren't sent to a third party).
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { applyPrefs, loadPrefs } from './theme.js'
import './styles.css'

applyPrefs(loadPrefs())

// Phones show tables as stacked cards. Each cell gets its column heading as a label,
// taken from the table's own header, so every table works without extra markup.
function labelTables(root = document) {
  for (const table of root.querySelectorAll('table')) {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim())
    if (!heads.length) continue
    for (const tr of table.querySelectorAll('tbody tr')) {
      [...tr.children].forEach((td, i) => { if (td.getAttribute('data-label') !== (heads[i] || '')) td.setAttribute('data-label', heads[i] || '') })
    }
  }
}
new MutationObserver(() => labelTables()).observe(document.getElementById('root'), { childList: true, subtree: true })
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)

// Installable app (laptop + phone). Only in the built site; the dev server has no service worker.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}
