import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, powerSaveBlocker, safeStorage, screen, session } from 'electron'
import en from '../locales/en.json'
import ko from '../locales/ko.json'
import { THEMES, type AddDeviceInput, type LanguageSetting, type Result, type Settings } from '../shared/types'
import { closeConsole, focusConsole, showConsole } from './console'
import { AppError } from './errors'
import { readImage } from './image-server'
import { DeviceService, type Cipher } from './service'
import { Storage } from './storage'
import { startInstaller, Updater } from './updater'

const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const rendererDir = join(import.meta.dirname, '../renderer/')
let window: BrowserWindow | null = null

// Chromium has background services of its own (spell-check dictionaries, for
// example) that bypass the page rules below, so it gets no network at all
// except the loopback tunnel of a console window (see console.ts).
// iLO and update traffic uses Node and is limited to LAN addresses there.
if (!devUrl) app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1')
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')

const cipher: Cipher = {
  async encrypt(text) {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new AppError('encryption_unavailable')
    return safeStorage.encryptStringAsync(text)
  },
  async decrypt(data) {
    return (await safeStorage.decryptStringAsync(Buffer.from(data))).result
  }
}

function handle<T>(channel: string, action: (...args: unknown[]) => T | Promise<T>): void {
  ipcMain.handle(channel, async (event, ...args): Promise<Result<T>> => {
    if (!window || event.senderFrame !== window.webContents.mainFrame) return { ok: false, code: 'internal' }
    try {
      return { ok: true, data: await action(...args) }
    } catch (e) {
      if (e instanceof AppError) return { ok: false, code: e.code, detail: e.detail }
      console.error(channel, e instanceof Error ? e.name : 'error')
      return { ok: false, code: 'internal' }
    }
  })
}

function blockExternalTraffic(): void {
  const allowed = (url: string): boolean => {
    if (!devUrl) return url.startsWith(pathToFileURL(rendererDir).href) || url.startsWith('data:')
    if (/^(devtools|data|blob):/.test(url)) return true
    return new URL(url).host === new URL(devUrl).host
  }
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !allowed(details.url) })
  })
  session.defaultSession.setSpellCheckerEnabled(false)
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
}

function createWindow(): void {
  // Wide by default, but never larger than the screen.
  const area = screen.getPrimaryDisplay().workAreaSize
  window = new BrowserWindow({
    width: Math.min(1760, area.width),
    height: Math.min(820, area.height),
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: 'iLO Manager',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14181d' : '#f4f6f8',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => {
    window = null
    closeConsole()
  })
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(rendererDir, 'index.html'))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())

  void app.whenReady().then(() => {
    // macOS needs these menus for its shortcuts, such as copy and quit.
    Menu.setApplicationMenu(process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
      : null)
    blockExternalTraffic()

    const storage = new Storage(join(app.getPath('userData'), 'ilo-manager.db'))
    const service = new DeviceService(storage, cipher)
    const settings = (): Settings => {
      const setting = storage.getLanguage()
      const system = app.getPreferredSystemLanguages()[0] ?? app.getLocale()
      return { setting, language: setting === 'system' ? (/^ko\b/i.test(system) ? 'ko' : 'en') : setting, theme: storage.getTheme() }
    }

    // Also sets the title bar, and what the page's light and dark colours follow.
    nativeTheme.themeSource = storage.getTheme()
    handle('settings:get', settings)
    handle('settings:language', (value) => {
      if (value !== 'ko' && value !== 'en' && value !== 'system') throw new AppError('invalid_input')
      storage.setLanguage(value as LanguageSetting)
      return settings()
    })
    handle('settings:theme', (value) => {
      const theme = THEMES.find((name) => name === value)
      if (!theme) throw new AppError('invalid_input')
      storage.setTheme(theme)
      nativeTheme.themeSource = theme
      return settings()
    })
    handle('devices:list', () => storage.devices())
    handle('devices:probe', (host) => service.probe(host))
    handle('devices:add', (input) => service.add(input as AddDeviceInput))
    handle('devices:remove', async (id) => {
      await service.remove(id)
      closeConsole(Number(id))
      return null
    })
    handle('devices:overview', (id, password) => service.overview(id, password))
    handle('devices:hardware', (id) => service.hardware(id))
    handle('devices:info', (id, topic) => service.info(id, topic))
    handle('devices:events', (id, log, sync) => service.events(id, log, sync))
    handle('devices:clear-log', (id, log, confirmName) => service.clearLog(id, log, confirmName))
    handle('devices:boot', (id) => service.boot(id))
    handle('devices:boot-set', (id, target) => service.setBoot(id, target))
    handle('devices:boot-order', (id) => service.bootOrder(id))
    handle('devices:boot-order-set', (id, devices) => service.setBootOrder(id, devices))
    handle('devices:power', (id, action, password, confirmName) => service.power(id, action, password, confirmName))
    // A sleeping PC cannot serve an image, so sleep is held off meanwhile.
    let awake: number | null = null
    const updateSleep = (): void => {
      if (service.servesImages()) awake ??= powerSaveBlocker.start('prevent-app-suspension')
      else if (awake !== null) {
        powerSaveBlocker.stop(awake)
        awake = null
      }
    }
    const picked = new Map<string, string>()
    handle('devices:media', (id) => service.media(id).finally(updateSleep))
    handle('devices:media-insert', (id, kind, url, bootNext) => service.insertMedia(id, kind, url, bootNext))
    handle('devices:media-eject', (id, kind) => service.ejectMedia(id, kind).finally(updateSleep))
    handle('devices:image-pick', async (id, kind) => {
      if ((kind !== 'cd' && kind !== 'floppy') || !window) throw new AppError('invalid_input')
      const extension = kind === 'cd' ? 'iso' : 'img'
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
      })
      if (canceled || !filePaths[0]) return null
      const image = await readImage(filePaths[0], kind)
      picked.set(`${id}:${kind}`, filePaths[0])
      return { ...image, read: 0 }
    })
    handle('devices:image-insert', (id, kind, bootNext) => {
      const path = picked.get(`${id}:${kind}`)
      if (!path) throw new AppError('media_file')
      return service.insertImage(id, kind, path, bootNext).finally(updateSleep)
    })
    handle('devices:image-progress', (id) => service.imageProgress(id))
    handle('devices:power-status', (id) => service.powerStatus(id))
    const opening = new Set<number>()
    handle('devices:console', async (id) => {
      const key = Number(id)
      if (opening.has(key) || focusConsole(key)) return null
      opening.add(key)
      try {
        const access = await service.console(key)
        const text = (settings().language === 'ko' ? ko : en).console
        await showConsole(key, access, { title: `${access.name} - ${text.title}`, powerBlocked: text.powerBlocked })
      } finally {
        opening.delete(key)
      }
      return null
    })
    handle('csv:save', async (name, content) => {
      if (typeof name !== 'string' || typeof content !== 'string' || content.length > 20_000_000 || !window) {
        throw new AppError('invalid_input')
      }
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        defaultPath: join(app.getPath('documents'), `${name.replace(/[^\p{L}\p{N}._-]+/gu, '_')}.csv`),
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      })
      if (canceled || !filePath) return false
      try {
        await writeFile(filePath, content, 'utf8')
      } catch {
        throw new AppError('save_failed')
      }
      return true
    })

    const updater = new Updater(app.getVersion(), join(app.getPath('userData'), 'updates'))
    void updater.cleanUp().catch(() => {})
    let installing = false
    handle('update:info', () => updater.info())
    handle('update:check', () => updater.check())
    handle('update:install', async () => {
      if (!app.isPackaged || !['win32', 'darwin'].includes(process.platform)) throw new AppError('unsupported')
      if (installing) return null
      if (service.servesImages()) throw new AppError('media_in_use')
      installing = true
      try {
        const file = await updater.download()
        const allUsers = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
          .some((dir) => dir && process.execPath.toLowerCase().startsWith(dir.toLowerCase()))
        await startInstaller(file, allUsers)
      } finally {
        installing = false
      }
      setImmediate(() => app.quit())
      return null
    })

    // Closing ejects images this app serves, so ask first; quitting on macOS
    // comes here before the window is asked to close.
    let agreed = false
    const mayClose = (): boolean => {
      if (agreed || !window || !service.servesImages()) return true
      const text = (settings().language === 'ko' ? ko : en).media
      agreed = dialog.showMessageBoxSync(window, {
        type: 'warning', message: text.closeTitle, detail: text.closeDetail,
        buttons: [text.closeKeep, text.closeQuit], defaultId: 0, cancelId: 0, noLink: true
      }) === 1
      return agreed
    }
    let signedOut = false
    app.on('before-quit', (event) => {
      if (signedOut) return
      event.preventDefault()
      if (!mayClose()) return
      const limit = new Promise((done) => setTimeout(done, 5000))
      void Promise.race([service.closeAll(), limit]).finally(() => {
        signedOut = true
        app.quit()
      })
    })
    app.on('will-quit', () => storage.close())

    createWindow()
    window?.on('close', (event) => { if (!mayClose()) event.preventDefault() })
  })
}
