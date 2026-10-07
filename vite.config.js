import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' so the built site works from any Hostinger folder or subdomain.
// In dev, /api is proxied to a local PHP server (php -S localhost:8080 -t public) if one is running;
// with no API reachable the app falls back to demo mode with sample data.
export default defineConfig({
  base: './',
  plugins: [react()],
  // Two pages: the dashboard and the public Apply page.
  build: { rollupOptions: { input: { main: 'index.html', apply: 'apply.html' } } },
  server: { proxy: { '/api': 'http://localhost:8080' } },
})
