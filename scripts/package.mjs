// Builds an upload-ready zip for Hostinger, stripping anything local-only
// (your test config.php, the SQLite test database, test uploads).
import { rmSync, existsSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const dist = 'dist'
const strip = [join(dist, 'api', 'config.php'), join(dist, 'api', 'storage', 'files')]
for (const p of strip) if (existsSync(p)) rmSync(p, { recursive: true, force: true })
for (const f of readdirSync(join(dist, 'api', 'storage'))) {
  if (!['.htaccess', 'index.html'].includes(f)) rmSync(join(dist, 'api', 'storage', f), { recursive: true, force: true })
}
const zip = 'recruitment-desk-upload.zip'
if (existsSync(zip)) rmSync(zip)
// Windows' built-in tar writes forward-slash paths, which Hostinger's Linux unzip expects.
execFileSync('C:/Windows/System32/tar.exe', ['-a', '-c', '-f', zip, '-C', dist, '.'], { stdio: 'inherit' })
console.log(`Created ${zip} — upload and extract it inside your Hostinger folder.`)
