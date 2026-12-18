import { contextBridge, ipcRenderer } from 'electron'
import type { VonkApi } from '../shared/api'

const invoke =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)

const api: VonkApi = {
  getState: invoke('state:get') as VonkApi['getState'],
  getActivity: invoke('activity:get') as VonkApi['getActivity'],

  saveServer: invoke('server:save') as VonkApi['saveServer'],
  deleteServer: invoke('server:delete') as VonkApi['deleteServer'],
  testServer: invoke('server:test') as VonkApi['testServer'],
  resetHostKey: invoke('server:resetHostKey') as VonkApi['resetHostKey'],
  importSshConfig: invoke('ssh:importConfig') as VonkApi['importSshConfig'],
  openExternalSsh: invoke('ssh:openExternal') as VonkApi['openExternalSsh'],
  sshCommand: invoke('ssh:command') as VonkApi['sshCommand'],

  saveSite: invoke('site:save') as VonkApi['saveSite'],
  deleteSite: invoke('site:delete') as VonkApi['deleteSite'],
  detectSite: invoke('site:detect') as VonkApi['detectSite'],

  saveSnippet: invoke('snippet:save') as VonkApi['saveSnippet'],
  deleteSnippet: invoke('snippet:delete') as VonkApi['deleteSnippet'],

  updateSettings: invoke('settings:update') as VonkApi['updateSettings'],
  regenerateMcpToken: invoke('mcp:regenerateToken') as VonkApi['regenerateMcpToken'],
  restartMcp: invoke('mcp:restart') as VonkApi['restartMcp'],

  runShell: invoke('run:shell') as VonkApi['runShell'],
  runTinker: invoke('run:tinker') as VonkApi['runTinker'],
  introspect: invoke('site:introspect') as VonkApi['introspect'],
  logFiles: invoke('logs:files') as VonkApi['logFiles'],
  readLog: invoke('logs:read') as VonkApi['readLog'],
  artisanList: invoke('artisan:list') as VonkApi['artisanList'],
  artisanRun: invoke('artisan:run') as VonkApi['artisanRun'],
  artisanCancel: (runId) => ipcRenderer.send('artisan:cancel', runId),

  terminalOpen: invoke('term:open') as VonkApi['terminalOpen'],
  terminalWrite: (id, data) => ipcRenderer.send('term:write', id, data),
  terminalResize: (id, cols, rows) => ipcRenderer.send('term:resize', id, cols, rows),
  terminalClose: (id) => ipcRenderer.send('term:close', id),

  respondApproval: (id, approved) => ipcRenderer.send('approval:respond', id, approved),

  on: ((channel: string, fn: (payload: unknown) => void) => {
    const listener = (_e: unknown, payload: unknown) => fn(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }) as VonkApi['on']
}

contextBridge.exposeInMainWorld('vonk', api)
