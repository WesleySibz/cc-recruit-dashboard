import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' so the built site works from any Hostinger folder or subdomain.
// In dev, /api is proxied to a local PHP server (php -S localhost:8080 -t public) if one is running;
// with no API reachable the app falls back to demo mode with sample data.
// Content-Security-Policy for the built site: only this site's own scripts, styles, fonts and API.
// Added at build time only, because the dev server needs inline scripts for hot reload.
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "frame-src 'self' blob:",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ')
const csp = {
  name: 'csp', apply: 'build',
  transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
}

export default defineConfig({
  base: './',
  plugins: [react(), csp],
  // Two pages: the dashboard and the public Apply page.
  build: { rollupOptions: { input: { main: 'index.html', apply: 'apply.html' } } },
  server: { proxy: { '/api': 'http://localhost:8080' } },
})
