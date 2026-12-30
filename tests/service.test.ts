import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { get as httpGet } from 'node:http'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { firmwareAdvice, toHardware, toOverview } from '../src/main/normalize'
import { offerImage } from '../src/main/image-server'
import { DeviceService } from '../src/main/service'
import { Storage } from '../src/main/storage'
import { toCsv } from '../src/shared/csv'

const dir = mkdtempSync(join(tmpdir(), 'ilo-test-'))
let server: https.Server
let port = 0
let requests: string[] = []
let sessions = 0
let managerType = 'iLO 4'
let expired = false
let power = 'On'
let firmware = '2.82'
let reaction: 'obey' | 'ignore' | 'drop' | 'refuse' = 'obey'
let commands: string[] = []
let password = 'right'
let licensed = true
let media = { Image: '', Inserted: false, boot: false }
let mediaDrop = false
let reports: string[] = []
let reportReply = ''
let log: { number: number; updated: string; count?: number }[] = []
let logReply = 200
let bootOrder: string[] = []
let bootReply: 'ok' | 'refuse' | 'ignore' = 'ok'
let boot = { BootSourceOverrideTarget: 'None', BootSourceOverrideEnabled: 'Disabled' }

/** Like the real device: self-signed 1024-bit certificate, 400 on a bad login. */
beforeAll(async () => {
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')]
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:1024', '-nodes', '-sha256', '-days', '2', '-subj', '/CN=mock-ilo', '-keyout', key, '-out', cert], { stdio: 'ignore' })
  server = https.createServer({ key: readFileSync(key), cert: readFileSync(cert), ciphers: 'DEFAULT@SECLEVEL=0' }, (req, res) => {
    requests.push(`${req.method} ${req.url}`)
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      const send = (status: number, data: unknown, headers = {}): void => { res.writeHead(status, headers); res.end(JSON.stringify(data)) }
      if (req.url === '/ribcl') {
        reports.push(body)
        res.writeHead(200)
        const wanted = [...body.matchAll(/<DEVICE value="(\w+)"/g)].map((m) => m[1]!)
        if (wanted.length && bootReply === 'ok') bootOrder = wanted
        if (body.includes('PERSISTENT_BOOT')) {
          return res.end(`<RESPONSE STATUS="${wanted.length && bootReply === 'refuse' ? '0x0002' : '0x0000'}" MESSAGE='x'/>` +
            (wanted.length ? '' : `<PERSISTENT_BOOT>${bootOrder.map((d) => `<DEVICE value="${d}"/>`).join('')}</PERSISTENT_BOOT>`))
        }
        return res.end(reportReply)
      }
      if (req.url === '/redfish/v1/') return send(200, { Oem: { Hp: { Manager: [{ ManagerType: managerType, ManagerFirmwareVersion: firmware }] } } })
      if (req.url === '/redfish/v1/Systems/1/Actions/ComputerSystem.Reset/') {
        if (req.headers['x-auth-token'] !== 'tok') return send(401, {})
        const type = JSON.parse(body).ResetType as string
        commands.push(type)
        if (reaction === 'drop') return req.socket.destroy()
        if (reaction === 'refuse') return send(400, {})
        if (reaction === 'obey') power = type === 'On' ? 'On' : type === 'ForceRestart' ? power : 'Off'
        return send(200, {})
      }
      const slot = '/redfish/v1/Managers/1/VirtualMedia/2/'
      if (req.url?.startsWith(slot) && req.method !== 'GET') {
        if (req.headers['x-auth-token'] !== 'tok' || expired) return send(401, {})
        if (!licensed) return send(400, { error: { '@Message.ExtendedInfo': [{ MessageId: 'iLO.0.10.LicenseKeyRequired' }] } })
        const change = JSON.parse(body)
        media = req.method === 'PATCH'
          ? { Image: change.Image, Inserted: true, boot: change.Oem.Hp.BootOnNextServerReset }
          : { Image: '', Inserted: false, boot: false }
        if (mediaDrop) return req.socket.destroy()
        return send(200, {})
      }
      if (req.url?.endsWith('/Actions/LogService.ClearLog/') || (req.method === 'PATCH' && req.url === '/redfish/v1/Systems/1/')) {
        if (req.headers['x-auth-token'] !== 'tok' || expired) return send(401, {})
        if (req.method === 'PATCH') {
          // The real iLO refuses to switch the override off together with "None".
          const change = JSON.parse(body).Boot
          if (change.BootSourceOverrideTarget === 'None' && change.BootSourceOverrideEnabled) return send(400, {})
          boot = { BootSourceOverrideEnabled: 'Disabled', ...change }
          return send(200, {})
        }
        if (logReply === 200) log = [{ number: 999, updated: 'z' }]
        return send(logReply, {})
      }
      if (req.method === 'POST') {
        if (JSON.parse(body).Password !== password) return send(400, { error: {} })
        sessions++
        expired = false
        return send(201, {}, { 'X-Auth-Token': 'tok', Location: 'https://mock/redfish/v1/SessionService/Sessions/1/' })
      }
      if (req.headers['x-auth-token'] !== 'tok' || expired) return send(401, {})
      if (req.method === 'DELETE') { sessions--; return send(200, {}) }
      if (req.url === '/redfish/v1/Systems/1/') return send(200, { Model: 'ProLiant MicroServer Gen8', PowerState: power, Boot: { ...boot, BootSourceOverrideSupported: ['None', 'Usb', 'Pxe'] }, Actions: { '#ComputerSystem.Reset': { 'ResetType@Redfish.AllowableValues': ['On', 'ForceOff', 'ForceRestart', 'Nmi', 'PushPowerButton'] } } })
      if (req.url === '/redfish/v1/Managers/1/') return send(200, {})
      if (req.url === '/redfish/v1/Managers/1/VirtualMedia/') return send(200, { Members: [{ '@odata.id': slot }] })
      if (req.url === slot) return send(200, { MediaTypes: ['CD', 'DVD'], Image: media.Image, Inserted: media.Inserted, ConnectedVia: media.Inserted ? 'URI' : 'NotConnected', WriteProtected: true, Oem: { Hp: { BootOnNextServerReset: media.boot } } })
      if (req.url === '/redfish/v1/Managers/1/LicenseService/1/') return send(200, { License: licensed ? 'iLO Advanced' : 'iLO Standard' })
      const base = '/redfish/v1/Systems/1/'
      if (req.url === '/rest/v1/Chassis/1/Thermal') {
        const old = req.headers['odata-version'] === undefined
        return send(200, {
          Temperatures: [
            { Name: '01-Inlet Ambient', PhysicalContext: 'Intake', Oem: { Hp: { LocationXmm: 3, LocationYmm: 0 } }, ReadingCelsius: 35, UpperThresholdCritical: 42, UpperThresholdFatal: 46, Status: { Health: 'OK', State: 'Enabled' } },
            { Name: '02-CPU', ReadingCelsius: 40, UpperThresholdCritical: 70, UpperThresholdFatal: 0, Status: { Health: 'OK', State: 'Enabled' } },
            { Name: '04-HD Max', ReadingCelsius: 0, Status: { State: 'Absent' } }
          ],
          Fans: [{ FanName: 'Fan 1', ...(old ? { CurrentReading: 54, Units: 'Percent' } : {}), Status: { Health: 'OK', State: 'Enabled' } }]
        })
      }
      if (req.url === '/redfish/v1/Chassis/1/Power/') return send(200, { PowerSupplies: [{ Oem: { Hp: { BayNumber: 1 } }, Status: { Health: 'OK', State: 'Enabled' } }] })
      if (req.url === `${base}Memory/`) return send(200, { Members: [{ '@odata.id': `${base}Memory/proc1dimm1/` }] })
      if (req.url === `${base}Memory/proc1dimm1/`) return send(200, { SocketLocator: 'PROC  1 DIMM  1 ', SizeMB: 8192, DIMMType: 'DDR3', MaximumFrequencyMHz: 1600, DIMMStatus: 'GoodInUse' })
      const entries = /^\/rest\/v1\/(?:Systems\/1\/LogServices\/IML|Managers\/1\/LogServices\/IEL)\/Entries(?:\?page=(\d+))?$/.exec(req.url ?? '')
      if (entries) {
        const page = Number(entries[1] ?? 1)
        if (page > Math.max(1, Math.ceil(log.length / 30))) return send(400, {})
        return send(200, { Total: log.length, Items: log.slice((page - 1) * 30, page * 30).map((e) => ({
          Created: '2026-12-28T21:37:00Z', Severity: 'OK', Message: `event ${e.number}`, Number: e.count ?? 1, Oem: { Hp: { EventNumber: e.number, Updated: e.updated, Class: 10 } }
        })) })
      }
      return send(404, {})
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  port = (server.address() as AddressInfo).port
})
afterAll(() => { server.close(); rmSync(dir, { recursive: true }) })

const cipher = {
  encrypt: async (s: string) => Buffer.from(s).reverse(),
  decrypt: async (d: Uint8Array) => Buffer.from(d).reverse().toString()
}
let storage: Storage
let service: DeviceService
beforeEach(() => {
  requests = []
  sessions = 0
  managerType = 'iLO 4'
  expired = false
  power = 'On'
  firmware = '2.82'
  reaction = 'obey'
  commands = []
  password = 'right'
  licensed = true
  media = { Image: '', Inserted: false, boot: false }
  mediaDrop = false
  reports = []
  reportReply = '<GET_EMBEDDED_HEALTH_DATA><HEALTH_AT_A_GLANCE><FANS STATUS= "OK"/></HEALTH_AT_A_GLANCE></GET_EMBEDDED_HEALTH_DATA>'
  log = []
  logReply = 200
  bootOrder = ['USB', 'NETWORK1', 'HDD']
  bootReply = 'ok'
  boot = { BootSourceOverrideTarget: 'None', BootSourceOverrideEnabled: 'Disabled' }
  storage = new Storage(':memory:')
  service = new DeviceService(storage, cipher, async () => ({ ip: '127.0.0.1', port }), { pollMs: 10, confirmMs: 100, shutdownMs: 150 })
})
const input = (fingerprint: string, extra = {}) =>
  ({ host: 'mock', name: 'NAS', username: 'u', password: 'right', savePassword: true, fingerprint, ...extra })

describe('device service', () => {
  it('registers a device, reads it and releases every session', async () => {
    const { fingerprint, firmware } = await service.probe('mock')
    expect(firmware).toBe('2.82')
    const device = await service.add(input(fingerprint))
    expect(device).toMatchObject({ name: 'NAS', passwordSaved: true })
    expect(JSON.stringify(device)).not.toContain('right')
    const view = await service.overview(device.id)
    expect(view).toMatchObject({ model: 'ProLiant MicroServer Gen8', power: 'On', bios: null, license: null, firmwareAdvice: 'ok' })
    await service.overview(device.id)
    expect(sessions).toBe(1)
    await service.closeAll()
    expect(sessions).toBe(0)
    await expect(service.add(input(fingerprint))).rejects.toThrow('duplicate')
  })

  it('sends nothing at all when the certificate differs from the approved one', async () => {
    const device = storage.add({ name: 'x', host: 'mock', username: 'u', fingerprint: 'AA:BB', secret: await cipher.encrypt('right') })
    await expect(service.overview(device.id)).rejects.toThrow('fingerprint_mismatch')
    expect(requests).toEqual([])
  })

  it('accepts only a fingerprint that was shown', async () => {
    await expect(service.add(input('AA:BB'))).rejects.toThrow('fingerprint_mismatch')
    expect(requests).toEqual([])
  })

  it('does not store a device after a refused login', async () => {
    const { fingerprint } = await service.probe('mock')
    await expect(service.add(input(fingerprint, { password: 'wrong' }))).rejects.toThrow('auth_failed')
    expect(storage.devices()).toEqual([])
  })

  it('keeps an unsaved password for this run only', async () => {
    const { fingerprint } = await service.probe('mock')
    const { id } = await service.add(input(fingerprint, { savePassword: false }))
    expect(storage.secret(id)).toBeNull()
    await service.overview(id)
    const restarted = new DeviceService(storage, cipher, async () => ({ ip: '127.0.0.1', port }))
    await expect(restarted.overview(id)).rejects.toThrow('password_required')
    await restarted.overview(id, 'right')
    await restarted.overview(id)
  })

  it('refuses hosts that are not an iLO, and public addresses', async () => {
    managerType = 'Other'
    await expect(service.probe('mock')).rejects.toThrow('not_ilo')
    await expect(new DeviceService(storage, cipher).probe('8.8.8.8')).rejects.toThrow('not_private')
  })

  it('deletes the saved password with the device', async () => {
    const { fingerprint } = await service.probe('mock')
    const { id } = await service.add(input(fingerprint))
    await service.remove(id)
    expect(storage.secret(id)).toBeNull()
  })
})

it('normalises missing data and firmware versions', () => {
  expect(toOverview(null, null, null, new Date(0))).toMatchObject({ model: null, power: null, memoryGiB: null, firmwareAdvice: 'unknown' })
  expect(['2.52', '2.53', '2.81', '2.82', '3.00'].map((v) => firmwareAdvice(v)))
    .toEqual(['vulnerable', 'update_recommended', 'update_recommended', 'ok', 'ok'])
})

describe('reading a registered device', () => {
  let id = 0
  beforeEach(async () => {
    const { fingerprint } = await service.probe('mock')
    id = (await service.add(input(fingerprint))).id
    requests = []
  })
  const logins = (): number => requests.filter((r) => r.startsWith('POST')).length

  it('reads sensors, hides absent ones and gets fan speed from the older API', async () => {
    const h = await service.hardware(id)
    expect(h.temperatures).toEqual([
      { name: '01-Inlet Ambient', place: 'Intake', celsius: 35, critical: 42, fatal: 46, health: 'OK', x: 3, y: 0 },
      { name: '02-CPU', place: null, celsius: 40, critical: 70, fatal: null, health: 'OK', x: null, y: null }
    ])
    expect(h.fans).toEqual([{ name: 'Fan 1', percent: 54, health: 'OK' }])
    expect(h.powerSupplies).toEqual([{ name: 'PSU 1', health: 'OK' }])
    expect(h.memory).toEqual([{ slot: 'PROC 1 DIMM 1', sizeGiB: 8, type: 'DDR3', mhz: 1600, status: 'GoodInUse' }])
  })

  it('reads the XML health report with an escaped password and one fixed command', async () => {
    await service.remove(id)
    password = `a"<&'>한!@`
    const { fingerprint } = await service.probe('mock')
    id = (await service.add(input(fingerprint, { password }))).id
    expect((await service.info(id, 'summary')).sections[0]?.rows?.[0]?.[1]?.value).toBe('OK')
    expect(reports).toHaveLength(1)
    expect(reports[0]).toContain('PASSWORD="a&#34;&#60;&#38;&#39;&#62;한!@"')
    expect(reports[0]).toContain('<SERVER_INFO MODE="read"><GET_EMBEDDED_HEALTH/></SERVER_INFO>')
    reportReply = `<RESPONSE STATUS="0x005F" MESSAGE='Login failed.'/>`
    await expect(service.info(id, 'summary')).rejects.toThrow('report_refused')
    await expect(service.info(id, 'summary')).rejects.toThrow('report_refused')
    expect(reports).toHaveLength(2)
    expect((await service.overview(id)).power).toBe('On')
    reportReply = '<html>'
    await service.overview(id, password)
    await expect(service.info(id, 'summary')).rejects.toThrow('bad_response')
    await expect(service.info(id, '../Managers')).rejects.toThrow('invalid_input')
  })

  it('shares one session between simultaneous reads and renews an expired one', async () => {
    await Promise.all([service.overview(id), service.hardware(id), service.events(id, 'IML', true)])
    expect(logins()).toBe(1)
    expired = true
    await service.overview(id)
    expect(logins()).toBe(2)
  })

  it('tries a refused password once, then waits for a new one and saves it', async () => {
    password = 'changed'
    await expect(service.overview(id)).rejects.toThrow('auth_failed')
    await expect(service.hardware(id)).rejects.toThrow('auth_failed')
    await expect(service.overview(id)).rejects.toThrow('auth_failed')
    expect(logins()).toBe(1)
    await service.overview(id, 'changed')
    await service.closeAll()
    const restarted = new DeviceService(storage, cipher, async () => ({ ip: '127.0.0.1', port }))
    await restarted.overview(id)
    await restarted.closeAll()
  })

  it('reads only new pages and keeps old events after the log is cleared', async () => {
    const reads = (): number => requests.filter((r) => r.includes('/Entries')).length
    log = Array.from({ length: 100 }, (_, i) => ({ number: 100 + i, updated: 'a' }))
    expect((await service.events(id, 'IML', true)).events).toHaveLength(100)
    expect(reads()).toBe(4)
    requests = []
    log.push({ number: 200, updated: 'a' })
    expect((await service.events(id, 'IML', true)).events[0]).toMatchObject({ number: 200, count: 1, kind: 10 })
    expect(reads()).toBe(3)
    log.at(-1)!.count = 7
    expect((await service.events(id, 'IML', true)).events[0]?.count).toBe(7)
    log = [{ number: 201, updated: 'a' }]
    expect((await service.events(id, 'IML', true)).events).toHaveLength(102)
    log = []
    expect((await service.events(id, 'IML', true)).events).toHaveLength(102)
    requests = []
    expect((await service.events(id, 'IML', false)).events).toHaveLength(102)
    expect(requests).toEqual([])
  })

  it('keeps the two logs apart', async () => {
    log = [{ number: 5, updated: 'a' }]
    await service.events(id, 'IEL', true)
    expect((await service.events(id, 'IML', false)).collectedAt).toBeNull()
    expect((await service.events(id, 'IEL', false)).events).toHaveLength(1)
    await expect(service.events(id, '../x', true)).rejects.toThrow('invalid_input')
  })

  it('clears a log once, only with the device name, after saving its events', async () => {
    const clears = (): string[] => requests.filter((r) => r.includes('ClearLog'))
    log = [{ number: 5, updated: 'a' }]
    await expect(service.clearLog(id, 'IEL', 'nas')).rejects.toThrow('confirm_name')
    expect(clears()).toEqual([])
    logReply = 400
    await expect(service.clearLog(id, 'IEL', 'NAS')).rejects.toThrow('change_refused')
    expect(clears()).toHaveLength(1)
    expect(service.powerStatus(id).history[0]).toMatchObject({ action: 'clear_IEL', result: 'failed', error: 'change_refused' })
    logReply = 200
    expect((await service.clearLog(id, 'IEL', 'NAS')).events.map((e) => e.number)).toEqual([999, 5])
    expect(clears().at(-1)).toBe('POST /redfish/v1/Managers/1/LogServices/IEL/Actions/LogService.ClearLog/')
    expect(service.powerStatus(id).history[0]).toMatchObject({ action: 'clear_IEL', result: 'accepted' })
  })

  it('changes the boot order once, only by reordering what iLO lists', async () => {
    const writes = (): number => reports.filter((r) => r.includes('SET_PERSISTENT_BOOT')).length
    expect(await service.bootOrder(id)).toEqual(['USB', 'NETWORK1', 'HDD'])
    for (const bad of [['USB'], ['USB', 'NETWORK1', 'CDROM'], ['USB', 'USB', 'HDD'], 'USB', ['USB', 'NETWORK1', 'HDD"/>']]) {
      await expect(service.setBootOrder(id, bad)).rejects.toThrow('invalid_input')
    }
    expect(writes()).toBe(0)
    expect(await service.setBootOrder(id, ['HDD', 'USB', 'NETWORK1'])).toEqual(['HDD', 'USB', 'NETWORK1'])
    expect(writes()).toBe(1)
    expect(service.powerStatus(id).history[0]).toMatchObject({ action: 'boot_order', result: 'done' })
    for (bootReply of ['refuse', 'ignore'] as const) {
      await expect(service.setBootOrder(id, ['USB', 'HDD', 'NETWORK1'])).rejects.toThrow('change_refused')
    }
    expect(bootOrder).toEqual(['HDD', 'USB', 'NETWORK1'])
    expect(commands).toEqual([])
  })

  it('sets and cancels the one-time boot device without restarting', async () => {
    expect(await service.boot(id)).toEqual({ target: 'None', supported: ['None', 'Usb', 'Pxe'] })
    expect((await service.setBoot(id, 'Usb')).target).toBe('Usb')
    expect(boot.BootSourceOverrideEnabled).toBe('Once')
    expect((await service.setBoot(id, 'None')).target).toBe('None')
    await expect(service.setBoot(id, 'Hdd')).rejects.toThrow('unsupported')
    expect(commands).toEqual([])
  })
})

it('remembers the theme and ignores a damaged value', () => {
  expect(storage.getTheme()).toBe('system')
  storage.setTheme('dark')
  expect(storage.getTheme()).toBe('dark')
  storage.setTheme('pink' as never)
  expect(storage.getTheme()).toBe('system')
})

it('keeps events stored by version 1.3.0', () => {
  const file = join(dir, 'old.db')
  const old = new DatabaseSync(file)
  old.exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE devices (id INTEGER PRIMARY KEY, name TEXT NOT NULL, host TEXT NOT NULL UNIQUE, username TEXT NOT NULL,
      fingerprint TEXT NOT NULL, created_at TEXT NOT NULL, events_synced_at TEXT);
    CREATE TABLE credentials (device_id INTEGER PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE, secret BLOB NOT NULL);
    CREATE TABLE event_logs (device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE, number INTEGER NOT NULL,
      created TEXT, updated TEXT, severity TEXT, message TEXT NOT NULL, PRIMARY KEY (device_id, number));
    CREATE TABLE activity_logs (id INTEGER PRIMARY KEY, host TEXT NOT NULL, username TEXT NOT NULL, action TEXT NOT NULL,
      result TEXT NOT NULL, error TEXT, created TEXT NOT NULL);
    INSERT INTO devices VALUES (1, 'NAS', 'h', 'u', 'f', 'c', '2026-12-29T00:00:00Z');
    INSERT INTO credentials VALUES (1, x'01');
    INSERT INTO event_logs VALUES (1, 7, 'c', 'u', 'OK', 'kept');
    PRAGMA user_version = 3;
  `)
  old.close()
  const upgraded = new Storage(file)
  expect(upgraded.events(1, 'IML')).toEqual({
    collectedAt: '2026-12-29T00:00:00Z',
    events: [{ number: 7, created: 'c', updated: 'u', severity: 'OK', message: 'kept', count: null, kind: null }]
  })
  expect(upgraded.device(1).passwordSaved).toBe(true)
})

it('writes CSV that Excel reads as text', () => {
  expect(toCsv([['=1+1', 'a"b', '한글'], ['-x', '@y', 'ok']])).toBe('\uFEFF"\'=1+1","a""b","한글"\r\n"\'-x","\'@y","ok"\r\n')
})

it('returns empty lists when the device sends no hardware data', () => {
  expect(toHardware(null, null, [], new Date(0))).toMatchObject({ temperatures: [], fans: [], powerSupplies: [], memory: [] })
})

describe('power control (mock device only)', () => {
  let id = 0
  beforeEach(async () => {
    const { fingerprint } = await service.probe('mock')
    id = (await service.add(input(fingerprint))).id
  })
  const last = () => service.powerStatus(id).history[0]
  const finished = (result: string) => expect.poll(() => last()?.result, { timeout: 2000 }).toBe(result)

  it('shuts down with the power button and confirms it', async () => {
    await service.power(id, 'shutdown', 'right', undefined)
    expect(service.powerStatus(id).active?.result).toBe('waiting')
    await finished('done')
    expect(commands).toEqual(['PushPowerButton'])
    expect(service.powerStatus(id).active).toBeNull()
  })

  it('never presses the power button of a stopped server, even after an old reading', async () => {
    await service.overview(id)
    power = 'Off'
    for (const action of ['shutdown', 'force_off', 'force_restart']) {
      await expect(service.power(id, action, 'right', 'NAS')).rejects.toThrow('power_state')
    }
    expect(commands).toEqual([])
    await service.power(id, 'on', 'right', undefined)
    await finished('done')
    await expect(service.power(id, 'on', 'right', undefined)).rejects.toThrow('power_state')
    expect(commands).toEqual(['On'])
  })

  it('reports a shutdown that does not happen and never forces it', async () => {
    reaction = 'ignore'
    await service.power(id, 'shutdown', 'right', undefined)
    await expect(service.power(id, 'force_off', 'right', 'NAS')).rejects.toThrow('power_busy')
    await expect(service.remove(id)).rejects.toThrow('power_busy')
    await finished('unconfirmed')
    expect(commands).toEqual(['PushPowerButton'])
  })

  it('sends nothing without the right password, and does not ask iLO about it', async () => {
    const sent = requests.length
    for (const typed of [undefined, '', 'wrong', 'right ']) {
      await expect(service.power(id, 'shutdown', typed, undefined)).rejects.toThrow('wrong_password')
    }
    expect(requests.length).toBe(sent)
    expect(service.powerStatus(id).history).toEqual([])
  })

  it('requires the device name for forced actions', async () => {
    for (const name of [undefined, '', 'nas']) await expect(service.power(id, 'force_off', 'right', name)).rejects.toThrow('confirm_name')
    expect(commands).toEqual([])
    await service.power(id, 'force_restart', 'right', 'NAS')
    expect(last()?.result).toBe('accepted')
    await service.power(id, 'force_off', 'right', 'NAS')
    await finished('done')
    expect(commands).toEqual(['ForceRestart', 'ForceOff'])
  })

  it('sends a command once when the connection drops or iLO refuses', async () => {
    reaction = 'drop'
    await expect(service.power(id, 'shutdown', 'right', undefined)).rejects.toThrow('power_unknown')
    reaction = 'refuse'
    await expect(service.power(id, 'shutdown', 'right', undefined)).rejects.toThrow('power_refused')
    expect(commands).toHaveLength(2)
    expect(last()).toMatchObject({ result: 'failed', error: 'power_refused' })
  })

  it('renews an expired session before sending, still only once', async () => {
    await service.overview(id)
    expired = true
    await service.power(id, 'shutdown', 'right', undefined)
    expect(commands).toEqual(['PushPowerButton'])
    await finished('done')
  })

  it('blocks vulnerable firmware, unknown actions, and stops cleanly on exit', async () => {
    await expect(service.power(id, 'Nmi', 'right', 'NAS')).rejects.toThrow('invalid_input')
    firmware = '2.50'
    await expect(service.power(id, 'shutdown', 'right', undefined)).rejects.toThrow('firmware_blocked')
    expect(commands).toEqual([])
    firmware = '2.82'
    reaction = 'ignore'
    await service.power(id, 'shutdown', 'right', undefined)
    await service.closeAll()
    expect(last()?.result).toBe('unconfirmed')
    expect(sessions).toBe(0)
  })
})

describe('remote console', () => {
  const add = async (): Promise<number> => (await service.add(input((await service.probe('mock')).fingerprint))).id

  it('uses a session of its own and signs it out once', async () => {
    const id = await add()
    await service.overview(id)
    const access = await service.console(id)
    expect(access).toMatchObject({ name: 'NAS', token: 'tok', ip: '127.0.0.1', port })
    expect(sessions).toBe(2)
    await access.close()
    await access.close()
    expect(sessions).toBe(1)
    await service.closeAll()
    expect(sessions).toBe(0)
  })

  it('signs open consoles out on exit and never repeats a refused password', async () => {
    const id = await add()
    await service.console(id)
    password = 'changed'
    await expect(service.console(id)).rejects.toMatchObject({ code: 'auth_failed' })
    const sent = requests.length
    await expect(service.console(id)).rejects.toMatchObject({ code: 'auth_failed' })
    expect(requests.length).toBe(sent)
    await service.closeAll()
    expect(sessions).toBe(0)
    await expect(service.console(id)).rejects.toMatchObject({ code: 'internal' })
  })
})

describe('virtual media (mock device only)', () => {
  const url = 'http://192.168.0.10/images/dsm.iso'
  let id = 0
  beforeEach(async () => { id = (await service.add(input((await service.probe('mock')).fingerprint))).id })
  const changes = (): string[] => requests.filter((r) => /^(PATCH|POST) .*VirtualMedia/.test(r))

  it('serves an image of this PC to iLO only while it is connected', async () => {
    const file = join(dir, 'boot disc.iso')
    writeFileSync(file, Buffer.from('0123456789'))
    const slot = (await service.insertImage(id, 'cd', file, true)).slots[0]!
    expect(slot).toMatchObject({ inserted: true, bootNext: true, file: { name: 'boot disc.iso', size: 10, read: 0 } })
    expect(slot.image).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/image\.iso$/)
    expect(service.servesImages()).toBe(true)
    const get = (range?: string, url = slot.image!): Promise<Response> => fetch(url, { headers: range ? { range } : {} })
    expect(await (await get()).text()).toBe('0123456789')
    const part = await get('bytes=2-4')
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 2-4/10', '234'])
    expect(await (await get('bytes=-3')).text()).toBe('789')
    expect(await (await get('bytes=8-99')).text()).toBe('89')
    expect((await get('bytes=10-')).status).toBe(416)
    expect((await get(undefined, new URL('/other/image.iso', slot.image!).href)).status).toBe(404)
    expect(service.imageProgress(id)).toEqual([{ kind: 'cd', read: 18 }])
    expect((await service.ejectMedia(id, 'cd')).slots[0]).toMatchObject({ inserted: false, file: null })
    expect(service.servesImages()).toBe(false)
    await expect(get()).rejects.toThrow()
  })

  it('refuses other computers, wrong files and keeps nothing open after a refusal', async () => {
    const file = join(dir, 'a.iso')
    writeFileSync(file, 'x')
    const probe = https.createServer().listen(0, '127.0.0.1')
    await new Promise((done) => probe.once('listening', done))
    // Reached through 127.0.0.1, but only 127.0.0.1 may read.
    const offer = await offerImage(file, 'cd', { ip: '127.0.0.1', port: (probe.address() as AddressInfo).port })
    const foreign = httpGet({ host: '127.0.0.1', port: Number(new URL(offer.url).port), path: new URL(offer.url).pathname, localAddress: '127.0.0.9' })
    await expect(new Promise((done, fail) => foreign.once('response', done).once('error', fail))).rejects.toThrow()
    expect(offer.sent()).toBe(0)
    offer.stop()
    probe.close()
    await expect(service.insertImage(id, 'floppy', file, false)).rejects.toThrow('media_file')
    await expect(service.insertImage(id, 'cd', join(dir, 'none.iso'), false)).rejects.toThrow('media_file')
    licensed = false
    await expect(service.insertImage(id, 'cd', file, false)).rejects.toThrow('license_required')
    expect(service.servesImages()).toBe(false)
  })

  it('ejects its image when the app closes or the device is removed', async () => {
    const file = join(dir, 'b.iso')
    writeFileSync(file, 'x')
    await service.insertImage(id, 'cd', file, false)
    await service.remove(id)
    expect(media.Inserted).toBe(false)
    const { fingerprint } = await service.probe('mock')
    id = (await service.add(input(fingerprint))).id
    await service.insertImage(id, 'cd', file, false)
    await service.closeAll()
    expect(media.Inserted).toBe(false)
    expect(sessions).toBe(0)
  })

  it('keeps serving when the reply to the insert was lost', async () => {
    const file = join(dir, 'c.iso')
    writeFileSync(file, 'x')
    mediaDrop = true
    await expect(service.insertImage(id, 'cd', file, false)).rejects.toThrow('media_unknown')
    expect((await service.media(id)).slots[0]?.file?.name).toBe('c.iso')
    mediaDrop = false
    await service.ejectMedia(id, 'cd')
  })

  it('inserts an image, reports it and ejects it', async () => {
    expect((await service.media(id)).slots).toMatchObject([{ kind: 'cd', inserted: false, connected: false, image: null }])
    expect((await service.insertMedia(id, 'cd', url, true)).slots).toMatchObject([{ inserted: true, connected: true, image: url, bootNext: true }])
    await expect(service.insertMedia(id, 'cd', url, false)).rejects.toThrow('media_refused')
    expect((await service.ejectMedia(id, 'cd')).slots[0]?.inserted).toBe(false)
    expect(changes()).toHaveLength(2)
    expect(service.powerStatus(id).history.map((h) => [h.action, h.result])).toEqual(
      [['media_eject', 'accepted'], ['media_insert', 'failed'], ['media_insert', 'accepted']])
  })

  it('says when iLO has no license for it', async () => {
    licensed = false
    await expect(service.insertMedia(id, 'cd', url, false)).rejects.toThrow('license_required')
    expect((await service.media(id)).license).toBe('iLO Standard')
  })

  it('sends a change only once when the connection drops', async () => {
    mediaDrop = true
    await expect(service.insertMedia(id, 'cd', url, false)).rejects.toThrow('media_unknown')
    expect(changes()).toHaveLength(1)
  })

  it('refuses public, malformed and mismatched addresses before contacting iLO', async () => {
    const sent = requests.length
    for (const bad of ['', 'x.iso', 'ftp://192.168.0.10/a.iso', 'http://u:p@192.168.0.10/a.iso', 'http://192.168.0.10/a.img', null]) {
      await expect(service.insertMedia(id, 'cd', bad, false)).rejects.toThrow('media_url')
    }
    await expect(service.insertMedia(id, 'cd', 'http://8.8.8.8/a.iso', false)).rejects.toThrow('not_private')
    await expect(service.insertMedia(id, 'usb', url, false)).rejects.toThrow('invalid_input')
    expect(requests.length).toBe(sent)
  })
})
