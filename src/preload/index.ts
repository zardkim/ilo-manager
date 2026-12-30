import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/types'

const api: Api = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setLanguage: (setting) => ipcRenderer.invoke('settings:language', setting),
  setTheme: (theme) => ipcRenderer.invoke('settings:theme', theme),
  listDevices: () => ipcRenderer.invoke('devices:list'),
  probe: (host) => ipcRenderer.invoke('devices:probe', host),
  addDevice: (input) => ipcRenderer.invoke('devices:add', input),
  removeDevice: (id) => ipcRenderer.invoke('devices:remove', id),
  overview: (id, password) => ipcRenderer.invoke('devices:overview', id, password),
  hardware: (id) => ipcRenderer.invoke('devices:hardware', id),
  info: (id, topic) => ipcRenderer.invoke('devices:info', id, topic),
  events: (id, log, sync) => ipcRenderer.invoke('devices:events', id, log, sync),
  clearLog: (id, log, confirmName) => ipcRenderer.invoke('devices:clear-log', id, log, confirmName),
  boot: (id) => ipcRenderer.invoke('devices:boot', id),
  setBoot: (id, target) => ipcRenderer.invoke('devices:boot-set', id, target),
  bootOrder: (id) => ipcRenderer.invoke('devices:boot-order', id),
  setBootOrder: (id, devices) => ipcRenderer.invoke('devices:boot-order-set', id, devices),
  saveCsv: (name, content) => ipcRenderer.invoke('csv:save', name, content),
  power: (id, action, password, confirmName) => ipcRenderer.invoke('devices:power', id, action, password, confirmName),
  powerStatus: (id) => ipcRenderer.invoke('devices:power-status', id),
  media: (id) => ipcRenderer.invoke('devices:media', id),
  insertMedia: (id, kind, url, bootNext) => ipcRenderer.invoke('devices:media-insert', id, kind, url, bootNext),
  pickImage: (id, kind) => ipcRenderer.invoke('devices:image-pick', id, kind),
  insertImage: (id, kind, bootNext) => ipcRenderer.invoke('devices:image-insert', id, kind, bootNext),
  imageProgress: (id) => ipcRenderer.invoke('devices:image-progress', id),
  ejectMedia: (id, kind) => ipcRenderer.invoke('devices:media-eject', id, kind),
  openConsole: (id) => ipcRenderer.invoke('devices:console', id),
  updateInfo: () => ipcRenderer.invoke('update:info'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install')
}

contextBridge.exposeInMainWorld('ilo', api)
