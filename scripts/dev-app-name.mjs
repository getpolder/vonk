// Zet in dev de naam van de Electron-bundle op de productnaam, zodat macOS "Vonk" toont in de menubalk,
// het Dock en Cmd+Tab in plaats van "Electron". Alleen voor dev: de gebouwde app krijgt de naam van electron-builder.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, utimesSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'darwin') process.exit(0)

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { productName } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const app = join(root, 'node_modules', 'electron', 'dist', 'Electron.app')
const plist = join(app, 'Contents', 'Info.plist')
if (!productName || !existsSync(plist)) process.exit(0)

const plistBuddy = (command) => execFileSync('/usr/libexec/PlistBuddy', ['-c', command, plist], { encoding: 'utf8' }).trim()

let changed = false
for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
  if (plistBuddy(`Print :${key}`) === productName) continue
  plistBuddy(`Set :${key} ${productName}`)
  changed = true
}

if (changed) {
  // LaunchServices cachet bundle-info; een nieuwe mtime laat macOS de naam opnieuw inlezen.
  const now = new Date()
  utimesSync(app, now, now)
  console.log(`Electron-bundle voor dev hernoemd naar ${productName}`)
}
