import { randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, Notification, safeStorage, shell, type MenuItemConstructorOptions } from 'electron'
import type { ClientChannel } from 'ssh2'
import type { ServerSecrets, StateSnapshot } from '@shared/api'
import { t } from '@shared/i18n'
import { LOCAL_SERVER_ID, type ApprovalRequest, type Server, type Settings, type Site, type Snippet, type Target, type TinkerOptions } from '@shared/types'
import { Executor, runLocal } from './executor'
import { localQuote, shq } from './laravel/tinker'
import { McpHost } from './mcp/server'
import { SshPool } from './ssh/pool'
import { readSshConfig } from './ssh/sshConfig'
import { Store } from './store'
import icon from '../../resources/icon.png?asset'

let win: BrowserWindow | null = null

const store = new Store(join(app.getPath('userData'), 'vonk'), {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
  decrypt: (encoded) => safeStorage.decryptString(Buffer.from(encoded, 'base64'))
})

const pool = new SshPool({
  getServer: (id) => store.getServer(id),
  getSecret: (key) => store.getSecret(key),
  rememberHostKey: (id, fp) => store.setHostKey(id, fp)
})
const executor = new Executor(store, pool)

// --- Goedkeuringen voor MCP-acties --------------------------------------------
const pendingApprovals = new Map<string, (ok: boolean) => void>()
const APPROVAL_TIMEOUT_MS = 3 * 60 * 1000

function requestApproval(req: Omit<ApprovalRequest, 'id'>): Promise<boolean> {
  if (!win || win.isDestroyed()) return Promise.resolve(false)
  const id = randomUUID()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingApprovals.delete(id)
      resolve(false)
    }, APPROVAL_TIMEOUT_MS)
    pendingApprovals.set(id, (ok) => {
      clearTimeout(timer)
      pendingApprovals.delete(id)
      resolve(ok)
    })
    win!.webContents.send('approval', { ...req, id })
    if (!win!.isFocused()) {
      if (Notification.isSupported())
        new Notification({
          title: t('Vonk: approval requested'),
          body: t('{client} wants to run {action} on {target}', { client: req.client, action: req.action, target: req.targetLabel })
        }).show()
      win!.flashFrame(true)
    }
  })
}

const mcp = new McpHost(store, executor, requestApproval, (status) => win?.webContents.send('mcp-status', status))

// --- Terminal-sessies ----------------------------------------------------------
const terminals = new Map<string, ClientChannel>()
const artisanRuns = new Map<string, AbortController>()

function sshCommandFor(server: Server): string {
  const parts = ['ssh']
  if (server.port && server.port !== 22) parts.push('-p', String(server.port))
  if (server.auth.type === 'key') parts.push('-i', shq(server.auth.keyPath))
  if (server.jumpServerId) {
    const jump = store.getServer(server.jumpServerId)
    if (jump) parts.push('-J', `${jump.username}@${jump.host}${jump.port && jump.port !== 22 ? `:${jump.port}` : ''}`)
  }
  parts.push(`${server.username}@${server.host}`)
  return parts.join(' ')
}

function snapshot(): StateSnapshot {
  const secrets: StateSnapshot['secrets'] = {}
  for (const s of store.all.servers)
    secrets[s.id] = {
      password: store.hasSecret(`server:${s.id}:password`),
      passphrase: store.hasSecret(`server:${s.id}:passphrase`)
    }
  return {
    data: store.all,
    secrets,
    mcp: mcp.getStatus(),
    secureStorage: safeStorage.isEncryptionAvailable(),
    platform: process.platform
  }
}

function registerIpc(): void {
  ipcMain.handle('state:get', () => snapshot())
  ipcMain.handle('activity:get', () => store.activityLog)

  ipcMain.handle('server:save', (_e, input: Server, secrets: ServerSecrets) => {
    const server = store.saveServer(input)
    if (secrets.password !== undefined) store.setSecret(`server:${server.id}:password`, secrets.password || null)
    if (secrets.passphrase !== undefined) store.setSecret(`server:${server.id}:passphrase`, secrets.passphrase || null)
    pool.close(server.id) // nieuwe instellingen bij volgende verbinding
    return server
  })
  ipcMain.handle('server:delete', (_e, id: string) => {
    pool.close(id)
    store.deleteServer(id)
  })
  ipcMain.handle('server:test', async (_e, id: string) => {
    pool.close(id)
    const connected = t('Connected as {user} on {host}', { user: '$(whoami)', host: '$(hostname)' })
    return pool.exec(id, `echo "${connected}"; uname -srm; (php -v 2>/dev/null | head -n1) || echo "${t('php not found in PATH')}"`, {
      timeoutMs: 30_000
    })
  })
  ipcMain.handle('server:resetHostKey', (_e, id: string) => {
    pool.close(id)
    store.setHostKey(id, undefined)
  })
  ipcMain.handle('ssh:importConfig', () => readSshConfig())
  ipcMain.handle('ssh:command', (_e, id: string) => {
    const server = store.getServer(id)
    if (!server) throw new Error(t('Unknown server'))
    return sshCommandFor(server)
  })
  ipcMain.handle('ssh:openExternal', async (_e, id: string) => {
    const server = store.getServer(id)
    if (!server) throw new Error(t('Unknown server'))
    const cmd = sshCommandFor(server)
    if (process.platform === 'darwin') {
      const script = `tell application "Terminal" to do script ${JSON.stringify(cmd)}\ntell application "Terminal" to activate`
      spawn('osascript', ['-e', script], { detached: true, stdio: 'ignore' }).unref()
    } else if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k', cmd], { detached: true, stdio: 'ignore' }).unref()
    } else {
      const child = spawn('x-terminal-emulator', ['-e', `bash -lc ${shq(cmd)}`], { detached: true, stdio: 'ignore' })
      child.on('error', () => shell.openExternal(`ssh://${server.username}@${server.host}:${server.port || 22}`))
      child.unref()
    }
  })

  ipcMain.handle('site:save', (_e, input: Site) => store.saveSite(input))
  ipcMain.handle('site:delete', (_e, id: string) => store.deleteSite(id))
  ipcMain.handle('site:detect', (_e, serverId: string, path: string, phpBinary: string) => {
    if (serverId === LOCAL_SERVER_ID)
      return runLocal(`${localQuote(phpBinary)} artisan --version`, { cwd: path, timeoutMs: 30_000 })
    return pool.exec(serverId, `cd ${shq(path)} && ${shq(phpBinary)} artisan --version`, { timeoutMs: 30_000 })
  })

  ipcMain.handle('snippet:save', (_e, input: Snippet) => store.saveSnippet(input))
  ipcMain.handle('snippet:delete', (_e, id: string) => store.deleteSnippet(id))

  ipcMain.handle('settings:update', async (_e, patch: Partial<Settings>) => {
    const before = store.all.settings.mcp
    store.updateSettings(patch)
    applyTheme()
    const after = store.all.settings.mcp
    if (before.enabled !== after.enabled || before.port !== after.port) await mcp.start()
  })
  ipcMain.handle('mcp:regenerateToken', async () => {
    store.updateSettings({ mcp: { ...store.all.settings.mcp, token: randomBytes(24).toString('base64url') } })
    await mcp.start() // bestaande sessies verbreken
  })
  ipcMain.handle('mcp:restart', async () => {
    await mcp.start()
    return mcp.getStatus()
  })

  ipcMain.handle('run:shell', async (_e, targets: Target[], command: string) => {
    const results = await executor.many(targets, (t) => executor.shell(t, command))
    for (const r of results)
      store.addActivity({
        source: 'app',
        action: 'shell',
        targetLabel: r.label,
        detail: command,
        status: r.ok && r.result?.exitCode === 0 ? 'ok' : 'error'
      })
    return results
  })
  ipcMain.handle('run:tinker', async (_e, targets: Target[], code: string, options: TinkerOptions) => {
    const results = await executor.many(targets, (t) => executor.tinker(t, code, options))
    for (const r of results)
      store.addActivity({
        source: 'app',
        action: r.result?.rolledBack || options.rollback ? 'tinker (rollback)' : 'tinker',
        targetLabel: r.label,
        detail: code,
        status: r.ok && r.result?.ok ? 'ok' : 'error',
        summary: r.error ?? r.result?.error?.message
      })
    return results
  })

  ipcMain.handle('site:introspect', (_e, target: Target) => executor.introspect(target))
  ipcMain.handle('logs:files', (_e, target: Target) => executor.logFiles(target))
  ipcMain.handle('logs:read', (_e, target: Target, file: string, offset: number) => executor.readLog(target, file, offset))

  ipcMain.handle('artisan:list', (_e, target: Target) => executor.artisanList(target))
  ipcMain.handle('artisan:run', async (_e, runId: string, target: Target, args: string, columns: number) => {
    const ctrl = new AbortController()
    artisanRuns.set(runId, ctrl)
    let label = target.siteId ?? target.serverId
    try {
      label = executor.resolve(target).label
      // Uitvoer in kleine stukjes doorsturen; bundelen per tick houdt IPC licht bij veel output.
      let pending = ''
      let flush: ReturnType<typeof setTimeout> | null = null
      const result = await executor.artisan(target, args, {
        ansi: true,
        columns: Math.max(60, Math.min(columns || 120, 300)),
        signal: ctrl.signal,
        onData: (chunk) => {
          pending += chunk
          flush ??= setTimeout(() => {
            win?.webContents.send('artisan-data', { runId, data: pending })
            pending = ''
            flush = null
          }, 30)
        }
      })
      if (flush) clearTimeout(flush)
      if (pending) win?.webContents.send('artisan-data', { runId, data: pending })
      store.addActivity({
        source: 'app',
        action: 'artisan',
        targetLabel: label,
        detail: `php artisan ${args}`,
        status: result.exitCode === 0 ? 'ok' : 'error'
      })
      return result
    } catch (e) {
      store.addActivity({ source: 'app', action: 'artisan', targetLabel: label, detail: `php artisan ${args}`, status: 'error', summary: (e as Error).message })
      throw e
    } finally {
      artisanRuns.delete(runId)
    }
  })
  ipcMain.on('artisan:cancel', (_e, runId: string) => artisanRuns.get(runId)?.abort())

  ipcMain.handle('term:open', async (_e, serverId: string, cols: number, rows: number) => {
    const stream = await pool.shell(serverId, { term: 'xterm-256color', cols, rows })
    const id = randomUUID()
    terminals.set(id, stream)
    stream.on('data', (d: Buffer) => win?.webContents.send('terminal-data', { id, data: d.toString('utf8') }))
    stream.stderr.on('data', (d: Buffer) => win?.webContents.send('terminal-data', { id, data: d.toString('utf8') }))
    stream.on('close', () => {
      terminals.delete(id)
      win?.webContents.send('terminal-exit', { id })
    })
    return id
  })
  ipcMain.on('term:write', (_e, id: string, data: string) => terminals.get(id)?.write(data))
  ipcMain.on('term:resize', (_e, id: string, cols: number, rows: number) => terminals.get(id)?.setWindow(rows, cols, 0, 0))
  ipcMain.on('term:close', (_e, id: string) => {
    terminals.get(id)?.close()
    terminals.delete(id)
  })

  ipcMain.on('approval:respond', (_e, id: string, approved: boolean) => pendingApprovals.get(id)?.(approved))
}

function applyTheme(): void {
  nativeTheme.themeSource = store.all.settings.theme
  win?.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#18181b' : '#f5f5f6')
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Vonk',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#18181b' : '#f5f5f6',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // Vaste plek, zodat de ingeklapte zijbalk (52px) en --tl-inset in de CSS erop kunnen rekenen.
    trafficLightPosition: { x: 14, y: 13 },
    // macOS haalt het icoon uit de app-bundle (icon.icns); Windows en Linux gebruiken dit.
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true
    }
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.on('focus', () => win?.flashFrame(false))
  win.on('closed', () => {
    win = null
    for (const resolve of pendingApprovals.values()) resolve(false)
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

store.onChange(() => win?.webContents.send('state'))

/**
 * Eigen menu in plaats van het standaardmenu van Electron: daar staat Herladen op Cmd/Ctrl+R,
 * terwijl Cmd/Ctrl+R in Tinker uitvoeren is. Herladen kan alleen nog in development (Cmd/Ctrl+Shift+R).
 */
function buildMenu(): void {
  const mac = process.platform === 'darwin'
  const view: MenuItemConstructorOptions[] = [
    ...(app.isPackaged
      ? []
      : ([
          { role: 'forceReload', accelerator: 'CmdOrCtrl+Shift+R' },
          { role: 'toggleDevTools' },
          { type: 'separator' }
        ] as MenuItemConstructorOptions[])),
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' }
  ]
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: view },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.whenReady().then(async () => {
  // In dev draait de algemene Electron.app; zet het Dock-icoon zelf. In de gebouwde app komt het uit icon.icns.
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(icon)
  nativeTheme.themeSource = store.all.settings.theme
  registerIpc()
  buildMenu()
  createWindow()
  await mcp.start()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  pool.closeAll()
  void mcp.stop()
})
