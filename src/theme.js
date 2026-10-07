// Appearance preferences (theme, accent colour, brightness). Kept per device in
// localStorage: a screen setting, not shared data.
import { useEffect, useState } from 'react'

const KEY = 'cc-appearance'
export const ACCENTS = [
  { key: 'cc', label: 'Cash Converters (maroon + gold)', light: 'linear-gradient(135deg, #8b2232 50%, #eaaa00 50%)', dark: 'linear-gradient(135deg, #d0566a 50%, #eaaa00 50%)' },
  { key: 'maroon', label: 'Maroon', light: '#8b2232', dark: '#d0566a' },
  { key: 'navy', label: 'Navy', light: '#3e5c92', dark: '#8aa6dc' },
  { key: 'teal', label: 'Teal', light: '#0f766e', dark: '#2dd4bf' },
  { key: 'purple', label: 'Purple', light: '#6d28d9', dark: '#b197fc' },
  { key: 'charcoal', label: 'Charcoal', light: '#374151', dark: '#c9ced6' },
]
export const DEFAULTS = { theme: 'system', accent: 'cc', brightness: 100, textSize: 'normal' }
export const TEXT_SIZES = [{ key: 'normal', label: 'Normal', scale: 1 }, { key: 'large', label: 'Large', scale: 1.15 }, { key: 'xl', label: 'Extra large', scale: 1.3 }]

export function loadPrefs() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) } } catch { return { ...DEFAULTS } }
}

export function applyPrefs(p) {
  const root = document.documentElement
  if (p.theme === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', p.theme)
  root.setAttribute('data-accent', p.accent)
  root.style.setProperty('--text-scale', String(TEXT_SIZES.find((t) => t.key === p.textSize)?.scale ?? 1))
  // filter on the root element dims the whole page (modals included) without
  // changing the containing block for fixed elements.
  root.style.filter = Number(p.brightness) === 100 ? '' : `brightness(${p.brightness}%)`
}

const listeners = new Set()
let current = loadPrefs()

export function setPrefs(patch) {
  current = { ...current, ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* storage blocked */ }
  applyPrefs(current)
  listeners.forEach((f) => f(current))
}

export function usePrefs() {
  const [p, setP] = useState(current)
  useEffect(() => { listeners.add(setP); return () => listeners.delete(setP) }, [])
  return [p, setPrefs]
}

/** Effective theme right now, resolving 'system' through the OS setting. */
export function effectiveTheme(p) {
  if (p.theme !== 'system') return p.theme
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
