import { writeFile } from 'node:fs/promises'
import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, session } from 'electron'
import { AppError } from './errors'
import type { ConsoleAccess } from './service'

const LOAD_MS = 20_000

export interface ConsoleText { title: string; powerBlocked: string }

export const authority = ({ ip, port = 443 }: { ip: string; port?: number }): string =>
  `${net.isIPv6(ip) ? `[${ip}]` : ip}:${port}`

/**
 * Chromium has no network of its own in this app. A console window reaches its
 * iLO through this loopback tunnel, which refuses every other destination.
 */
export async function openTunnel(target: { ip: string; port?: number }): Promise<{ port: number; close: () => void }> {
  const sockets = new Set<net.Socket>()
  const track = (socket: net.Socket): void => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  }
  const server = http.createServer((_req, res) => { res.writeHead(403); res.end() })
  server.on('connection', track)
  server.on('connect', (req, client, head) => {
    client.on('error', () => {})
    if (req.url !== authority(target)) return void client.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    const upstream = net.connect(target.port ?? 443, target.ip, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      upstream.write(head)
      upstream.pipe(client).pipe(upstream)
    })
    track(upstream)
    upstream.on('error', () => client.destroy())
    upstream.on('close', () => client.destroy())
    client.on('close', () => upstream.destroy())
  })
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', done)
  })
  return {
    port: (server.address() as AddressInfo).port,
    close: () => {
      server.close()
      for (const socket of sockets) socket.destroy()
    }
  }
}

/** What the console page may request. Power goes through the app's own checks. */
export function consoleRequest(method: string, url: string, host: string): 'allow' | 'block' | 'power' {
  const { protocol, host: requested, pathname } = new URL(url)
  if (protocol === 'data:' || protocol === 'blob:') return 'allow'
  if (!['https:', 'wss:'].includes(protocol) || requested !== host) return 'block'
  return /\/host_power\b/.test(pathname) && method !== 'GET' ? 'power' : 'allow'
}

const windows = new Map<number, BrowserWindow>()

export function closeConsole(id?: number): void {
  for (const [key, window] of windows) if (id === undefined || id === key) window.destroy()
}

export function focusConsole(id: number): boolean {
  const window = windows.get(id)
  if (window?.isMinimized()) window.restore()
  window?.focus()
  return window !== undefined
}

/** Shows iLO's own HTML5 console in a window without any access to the app. */
export async function showConsole(id: number, access: ConsoleAccess, text: ConsoleText): Promise<void> {
  const tunnel = await openTunnel(access).catch((e) => { void access.close(); throw e })
  // Browsers leave the default port out of the address.
  const host = authority(access).replace(/:443$/, '')
  const pin = `sha256/${Buffer.from(access.fingerprint.replaceAll(':', ''), 'hex').toString('base64')}`
  const store = session.fromPartition(`console-${id}`, { cache: false })
  const window = new BrowserWindow({
    // iLO's bars around the usual 1024 x 768 picture
    width: 1024,
    height: 823,
    useContentSize: true,
    show: false,
    title: text.title,
    backgroundColor: '#000000',
    webPreferences: {
      session: store,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })
  windows.set(id, window)
  window.on('closed', () => {
    windows.delete(id)
    tunnel.close()
    void access.close()
    void store.clearStorageData()
  })

  let warned = false
  const page = window.webContents
  store.setSpellCheckerEnabled(false)
  store.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'fullscreen'))
  store.setCertificateVerifyProc(({ certificate }, callback) => callback(certificate.fingerprint === pin ? 0 : -2))
  store.webRequest.onBeforeRequest(({ method, url }, callback) => {
    const verdict = consoleRequest(method, url, host)
    callback({ cancel: verdict !== 'allow' })
    if (verdict !== 'power' || warned) return
    warned = true
    void dialog.showMessageBox(window, { type: 'info', title: text.title, message: text.powerBlocked })
      .finally(() => { warned = false })
  })
  page.on('will-navigate', (event) => event.preventDefault())
  page.on('page-title-updated', (event) => event.preventDefault())
  page.on('will-prevent-unload', (event) => event.preventDefault())
  // The page's screen capture opens a blank window; save the picture instead.
  page.setWindowOpenHandler(({ url }) => {
    if (url === '' || url === 'about:blank') void savePicture(window, text.title).catch(() => {})
    return { action: 'deny' }
  })

  try {
    // "<-loopback>" stops Chromium from bypassing the proxy for link-local addresses.
    await store.setProxy({ proxyRules: `127.0.0.1:${tunnel.port}`, proxyBypassRules: '<-loopback>' })
    await store.cookies.set({ url: `https://${host}`, name: 'sessionKey', value: access.token, secure: true })
    let status = 0
    page.on('did-navigate', (_event, _url, code) => { status = code })
    let timer: ReturnType<typeof setTimeout> | undefined
    const limit = new Promise<never>((_done, fail) => {
      timer = setTimeout(() => fail(new AppError('timeout')), LOAD_MS)
    })
    const load = window.loadURL(`https://${host}/irc.html`).catch(() => { throw new AppError('unreachable') })
    await Promise.race([load, limit]).finally(() => clearTimeout(timer))
    // Firmware before 2.70 has no HTML5 console.
    if (status !== 200) throw new AppError(status === 404 ? 'unsupported' : 'bad_response')
    // The page's own close button only hides the picture.
    await page.executeJavaScript(
      "document.querySelectorAll('.btnVideoClose').forEach((b) => b.addEventListener('click', () => window.close())); 0"
    )
    window.show()
  } catch (e) {
    if (!window.isDestroyed()) window.destroy()
    throw e
  }
}

async function savePicture(window: BrowserWindow, name: string): Promise<void> {
  const data: unknown = await window.webContents
    .executeJavaScript("document.getElementById('rc_video').toDataURL('image/png')")
  const prefix = 'data:image/png;base64,'
  if (typeof data !== 'string' || !data.startsWith(prefix) || data.length > 50_000_000) return
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: join(app.getPath('pictures'), `${name.replace(/[^\p{L}\p{N}._-]+/gu, '_')}.png`),
    filters: [{ name: 'PNG', extensions: ['png'] }]
  })
  if (canceled || !filePath) return
  await writeFile(filePath, Buffer.from(data.slice(prefix.length), 'base64'))
}
