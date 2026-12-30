// Takes the screenshots of the help page from the built app with example data.
// No device is contacted. Run "npm run build" first, then "npm run help-shots", then build again.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const { app, BrowserWindow, ipcMain, nativeTheme } = electron
const root = join(import.meta.dirname, '..')
const target = join(root, 'src/renderer/src/help')
const now = '2026-01-15T01:30:00Z'
const later = (minutes) => new Date(Date.parse(now) + minutes * 60_000).toISOString()
const state = (value) => ({ value, group: 'state' })
const cell = (value) => ({ value })
const facts = (title, values) => ({ title, facts: Object.entries(values).map(([key, value]) => ({ key, value })) })
const sensor = (name, place, celsius, critical, x, y, health = 'OK') => ({ name, place, celsius, critical, fatal: null, health, x, y })
const event = (number, severity, minutes, message, kind = null, count = 1) =>
  ({ number, severity, created: now, updated: later(minutes), message, count, kind })

let language = 'ko'
let theme = 'light'
const settings = () => ({ setting: language, language, theme })
const answers = {
  'settings:get': settings,
  'devices:list': () => [{ id: 1, name: 'My Server', host: '192.168.0.10', username: 'admin', fingerprint: '', passwordSaved: true }],
  'devices:probe': () => ({
    host: '192.168.0.10', ip: '192.168.0.10', managerType: 'iLO 4', firmware: '2.82',
    fingerprint: Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0')).join(':')
  }),
  'devices:overview': () => ({
    collectedAt: now, power: 'On', health: 'OK', model: 'ProLiant MicroServer Gen8', hostName: 'MY-SERVER', cpuModel: 'Intel(R) Xeon(R) CPU',
    cpuCount: 1, memoryGiB: 16, bios: 'J06', firmware: '2.82', license: 'iLO Advanced', firmwareAdvice: 'ok'
  }),
  'devices:hardware': () => ({
    collectedAt: now,
    temperatures: [
      sensor('01-Inlet Ambient', 'Intake', 24, 42, 3, 0), sensor('02-CPU', 'CPU', 40, 70, 10, 6), sensor('03-P1 DIMM 1-2', 'SystemBoard', 32, 87, 14, 7),
      sensor('05-Chipset', 'SystemBoard', 48, 105, 4, 2), sensor('07-VR P1 Zone', 'SystemBoard', 82, 85, 9, 12, 'Warning'), sensor('12-Sys Exhaust', 'Exhaust', 38, 68, 10, 15)
    ],
    fans: [{ name: 'Fan 1', percent: 35, health: 'OK' }], powerSupplies: [{ name: 'PSU 1', health: 'OK' }], memory: []
  }),
  'devices:info': () => ({ collectedAt: now, sections: [facts('details', { productId: cell('000000-000'), serial: cell('EXAMPLE123'), uuid: cell('00000000-0000-0000-0000-000000000000'), iloHealth: state('OK') })] }),
  'devices:events': (_id, log) => ({
    collectedAt: now,
    events: log === 'IML' ? [
      event(104, 'Warning', 9, 'Example: a temperature sensor is above its normal range.', 10),
      event(103, 'OK', 6, 'Example: iLO firmware was updated.', 32),
      event(102, 'Critical', 4, 'Example: a fan has failed.', 10, 3),
      event(101, 'OK', 0, 'Example: the log was cleared.', 33)
    ] : []
  }),
  'devices:power-status': () => ({ active: null, history: [
    { id: 2, username: 'admin', action: 'on', result: 'done', error: null, created: later(5) },
    { id: 1, username: 'admin', action: 'shutdown', result: 'done', error: null, created: now }
  ] }),
  'devices:boot': () => ({ target: 'None', supported: ['None', 'Usb', 'Cd', 'Hdd', 'Pxe', 'BiosSetup'] }),
  'devices:boot-order': () => ['USB', 'NETWORK1', 'HDD', 'CDROM', 'FLOPPY'],
  'devices:media': () => ({ collectedAt: now, license: 'iLO Advanced', slots: [
    { kind: 'cd', inserted: true, connected: true, image: 'http://192.168.0.20:50000/example/image.iso', readOnly: true, bootNext: true,
      file: { name: 'installer.iso', size: 4_200_000_000, read: 185_000_000 } },
    { kind: 'floppy', inserted: false, connected: false, image: null, readOnly: true, bootNext: false, file: null }
  ] }),
  'devices:image-progress': () => [],
  'update:info': () => ({ current: JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, available: null, percent: 0, manual: false })
}
answers['update:check'] = answers['update:info']

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
app.commandLine.appendSwitch('force-prefers-reduced-motion')
app.setPath('userData', join(tmpdir(), 'ilomanager-help-shots'))
setTimeout(() => app.exit(1), 90_000)

void app.whenReady().then(async () => {
  for (const [channel, answer] of Object.entries(answers)) {
    ipcMain.handle(channel, (_event, ...args) => ({ ok: true, data: answer(...args) }))
  }
  mkdirSync(target, { recursive: true })
  const window = new BrowserWindow({ show: false, webPreferences: { preload: join(root, 'out/preload/index.cjs'), sandbox: true, offscreen: false } })
  const page = window.webContents
  const js = (code) => page.executeJavaScript(code)
  const menu = (icon) => js(`document.querySelectorAll('.menu .item')[${['overview', 'system', 'ilolog', 'events', 'diagnostics', 'console', 'media', 'boot', 'power'].indexOf(icon)}].click()`)
  const SHOTS = {
    overview: () => menu('overview'),
    temperatures: async () => { await menu('system'); await wait(80); await js("document.querySelectorAll('.tabs button')[2].click()"); await wait(200); await js("document.querySelector('.heatmap').scrollIntoView()") },
    events: () => menu('events'),
    power: () => menu('power'),
    boot: () => menu('boot'),
    console: () => menu('console'),
    media: () => menu('media'),
    add: async () => {
      await js("document.querySelector('.section .icon-only').click()"); await wait(80)
      await js("{ const i = document.querySelector('main input'); i.value = '192.168.0.10'; i.dispatchEvent(new Event('input')); document.querySelector('main .primary').click() }")
    }
  }
  for (language of ['ko', 'en']) {
    for (theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme
      await window.loadFile(join(root, 'out/renderer/index.html'))
      window.setContentSize(1000, 640)
      await wait(500)
      for (const [name, prepare] of Object.entries(SHOTS)) {
        await prepare()
        await wait(350)
        const png = (await page.capturePage()).toDataURL()
        const webp = await js(`new Promise((done) => { const i = new Image(); i.onload = () => {
          const c = document.createElement('canvas'); c.width = i.width; c.height = i.height
          c.getContext('2d').drawImage(i, 0, 0); done(c.toDataURL('image/webp', 0.85)) }; i.src = ${JSON.stringify(png)} })`)
        writeFileSync(join(target, `${name}-${language}-${theme}.webp`), Buffer.from(webp.split(',')[1], 'base64'))
      }
    }
  }
  app.exit(0)
}).catch((e) => { console.error(e); app.exit(1) })
