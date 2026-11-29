// Builds the Windows desktop app: dist-desktop/GroundControl.exe
//   PHP_DIR=<unzipped php-8.3.x-nts-Win32-vs16-x64 folder, plus vcruntime140*.dll and cacert.pem>
//   node desktop/build.mjs
// Needs Node and Go. The PHP folder is downloaded by .github/workflows/desktop.yml.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const php = process.env.PHP_DIR && resolve(process.env.PHP_DIR)
if (!php || !existsSync(join(php, 'php.exe'))) throw new Error('Set PHP_DIR to the unzipped Windows PHP folder')
for (const f of ['vcruntime140.dll', 'cacert.pem', 'ext/php_pdo_sqlite.dll', 'extras/ssl/openssl.cnf']) {
  if (!existsSync(join(php, f))) throw new Error(`PHP_DIR is missing ${f}`)
}
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts })
const stage = join(root, 'desktop', '.stage')
rmSync(stage, { recursive: true, force: true })

// 1. The site, built so it never shows sample data on 127.0.0.1.
run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--outDir', join(stage, 'www'), '--emptyOutDir'],
  { env: { ...process.env, VITE_DESKTOP: '1' }, shell: process.platform === 'win32' })
const api = join(stage, 'www', 'api')
rmSync(join(api, 'config.php'), { force: true })
for (const f of readdirSync(join(api, 'storage'))) {
  if (!['.htaccess', 'index.html'].includes(f)) rmSync(join(api, 'storage', f), { recursive: true, force: true })
}

// 2. Launcher helpers.
for (const f of ['router.php', 'tool.php']) cpSync(join(root, 'desktop', f), join(stage, f))

// 3. PHP, without the developer tools and the unused intl (ICU) libraries.
const skip = new Set(['dev', 'lib', 'extras', 'php8embed.lib', 'phpdbg.exe', 'php8phpdbg.dll', 'php-cgi.exe', 'deplister.exe'])
mkdirSync(join(stage, 'php'))
for (const f of readdirSync(php)) {
  if (skip.has(f) || /^icu.*\.dll$/i.test(f) || /^php\.ini/.test(f)) continue
  cpSync(join(php, f), join(stage, 'php', f), { recursive: true })
}
cpSync(join(php, 'extras', 'ssl'), join(stage, 'php', 'extras', 'ssl'), { recursive: true })

// 4. Pack it into the launcher and build the .exe.
const launcher = join(root, 'desktop', 'launcher')
run('go', ['run', '.', stage, join(launcher, 'payload.zip')], { cwd: join(root, 'desktop', 'pack') })
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const out = join(root, 'dist-desktop')
mkdirSync(out, { recursive: true })
run('go', ['build', '-trimpath', '-ldflags', `-s -w -X main.version=${version}`, '-o', join(out, 'GroundControl.exe'), '.'],
  { cwd: launcher, env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' } })
rmSync(stage, { recursive: true, force: true })
console.log(`Built ${join(out, 'GroundControl.exe')}`)
