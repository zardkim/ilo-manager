import {
  FORCED, INFO_TOPICS, LOGS, POWER_ACTIONS,
  type ActivityAction, type AddDeviceInput, type BootStatus, type Device, type EventList, type Hardware, type IloEvent, type Info, type LogName, type MediaKind, type MediaSlot,
  type Overview, type PowerAction, type PowerStatus, type ProbeResult, type VirtualMedia
} from '../shared/types'
import { createHash, timingSafeEqual } from 'node:crypto'
import { AppError } from './errors'
import { offerImage, type ImageOffer } from './image-server'
import { IloClient, readFingerprint, type Endpoint } from './ilo-client'
import { readInfo } from './info'
import { parseHost, parseImageUrl, requireLan, resolveLan } from './lan'
import { firmwareAdvice, list, memberPaths, pick, powerState, rootInfo, toBoot, toEvent, toHardware, toMediaSlot, toMemory, toOverview } from './normalize'
import type { Storage } from './storage'

const MAX_PAGES = 20
const LOG_PATHS: Record<LogName, string> = {
  IML: '/rest/v1/Systems/1/LogServices/IML/Entries',
  IEL: '/rest/v1/Managers/1/LogServices/IEL/Entries'
}

const MEDIA = '/redfish/v1/Managers/1/VirtualMedia/'
const SYSTEM = '/redfish/v1/Systems/1/'
/** from: the state the server must be in; to: the state that proves success. */
const POWER: Record<PowerAction, { type: string; from: string; to: string | null }> = {
  on: { type: 'On', from: 'Off', to: 'On' },
  // iLO 4 has no graceful shutdown: this presses the power button, which would
  // turn a stopped server on. That is why "from" is checked right before.
  shutdown: { type: 'PushPowerButton', from: 'On', to: 'Off' },
  force_off: { type: 'ForceOff', from: 'On', to: 'Off' },
  force_restart: { type: 'ForceRestart', from: 'On', to: null }
}

export interface PowerTiming { pollMs: number; confirmMs: number; shutdownMs: number }
const TIMING: PowerTiming = { pollMs: 5_000, confirmMs: 60_000, shutdownMs: 300_000 }

/** A separate iLO session for one console window; close() signs it out. */
export interface ConsoleAccess extends Endpoint {
  name: string
  fingerprint: string
  token: string
  close(): Promise<void>
}

export interface Cipher {
  encrypt(text: string): Promise<Uint8Array>
  decrypt(data: Uint8Array): Promise<string>
}

const required = (value: unknown, max: number): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new AppError('invalid_input')
  return value
}

const logName = (value: unknown): LogName => {
  const found = LOGS.find((l) => l === value)
  if (!found) throw new AppError('invalid_input')
  return found
}
const digest = (text: string): Buffer => createHash('sha256').update(text).digest()

export class DeviceService {
  /** Fingerprints shown to the user in this run; only these can be approved. */
  private readonly shown = new Map<string, string>()
  /** Passwords the user chose not to save; kept until the app exits. */
  private readonly remembered = new Map<number, string>()
  private readonly refused = new Set<number>()
  /** Devices whose XML interface refused the password; not asked again until a new one is typed. */
  private readonly reportRefused = new Set<number>()
  private readonly clients = new Map<number, IloClient>()
  private readonly queues = new Map<number, Promise<unknown>>()
  /** Memory modules cannot change while the app talks to a running server. */
  private readonly dimms = new Map<number, Hardware['memory']>()

  private readonly consoles = new Set<IloClient>()

  /** Devices with a power action in progress, by activity ID. */
  private readonly powering = new Map<number, number>()
  private closing = false
  /** Images of this PC that an iLO is using now. */
  private readonly offers = new Map<number, Map<MediaKind, ImageOffer>>()

  constructor(
    private readonly storage: Storage,
    private readonly cipher: Cipher,
    private readonly locate: (host: string) => Promise<Endpoint> = async (h) => ({ ip: await resolveLan(h) }),
    private readonly timing = TIMING,
    private readonly locateImage: (host: string) => Promise<unknown> = requireLan
  ) {}

  async probe(input: unknown): Promise<ProbeResult> {
    const host = parseHost(required(input, 300))
    const endpoint = await this.locate(host)
    const fingerprint = await readFingerprint(endpoint)
    const client = new IloClient(endpoint, fingerprint)
    try {
      const { managerType, firmware } = rootInfo(await client.root())
      if (!managerType?.startsWith('iLO')) throw new AppError('not_ilo')
      this.shown.set(host, fingerprint)
      return { host, ip: endpoint.ip, fingerprint, managerType, firmware }
    } finally {
      await client.close()
    }
  }

  async add(input: AddDeviceInput): Promise<Device> {
    const host = parseHost(required(input?.host, 300))
    const name = required(input.name, 100).trim()
    const username = required(input.username, 100)
    const password = required(input.password, 200)
    const fingerprint = required(input.fingerprint, 200)
    if (this.shown.get(host) !== fingerprint) throw new AppError('fingerprint_mismatch')
    if (this.storage.hasHost(host)) throw new AppError('duplicate')

    const client = new IloClient(await this.locate(host), fingerprint)
    try {
      await client.login(username, password)
    } finally {
      await client.close()
    }
    const secret = input.savePassword === true ? await this.cipher.encrypt(password) : null
    const device = this.storage.add({ name, host, username, fingerprint, secret })
    if (!secret) this.remembered.set(device.id, password)
    return device
  }

  async remove(id: unknown): Promise<null> {
    const key = Number(id)
    if (this.powering.has(key)) throw new AppError('power_busy')
    await this.withdraw(key)
    this.storage.remove(key)
    this.remembered.delete(key)
    this.refused.delete(key)
    this.reportRefused.delete(key)
    this.dimms.delete(key)
    await this.disconnect(key)
    return null
  }

  overview(id: unknown, typed?: unknown): Promise<Overview> {
    const password = typed === undefined ? undefined : required(typed, 200)
    return this.read(id, async (client) => {
      const root = await client.root()
      const system = await client.get('/redfish/v1/Systems/1/')
      const manager = await client.get('/redfish/v1/Managers/1/')
      return toOverview(root, system, manager, new Date())
    }, password)
  }

  hardware(id: unknown): Promise<Hardware> {
    return this.read(id, async (client, device) => {
      const thermal = await client.get('/rest/v1/Chassis/1/Thermal')
      const power = await client.get('/redfish/v1/Chassis/1/Power/')
      let memory = this.dimms.get(device.id)
      if (!memory) {
        memory = []
        for (const path of memberPaths(await client.get('/redfish/v1/Systems/1/Memory/'))) {
          memory.push(toMemory(await client.get(path)))
        }
        this.dimms.set(device.id, memory)
      }
      return toHardware(thermal, power, memory, new Date())
    })
  }

  async info(id: unknown, input: unknown): Promise<Info> {
    const topic = INFO_TOPICS.find((t) => t === input)
    if (!topic) throw new AppError('invalid_input')
    return this.read(id, async (client, device) => ({
      collectedAt: new Date().toISOString(),
      sections: await readInfo(topic, {
        get: (path) => client.get(path),
        health: () => this.withPassword(device, (password) => client.healthReport(device.username, password))
      })
    }))
  }

  /** For the XML interface; once it refuses a password it is not tried again. */
  private async withPassword<T>(device: Device, work: (password: string) => Promise<T>): Promise<T> {
    if (this.reportRefused.has(device.id)) throw new AppError('report_refused')
    try {
      return await work(await this.password(device.id))
    } catch (e) {
      if (e instanceof AppError && e.code === 'report_refused') this.reportRefused.add(device.id)
      throw e
    }
  }

  bootOrder(id: unknown): Promise<string[]> {
    return this.read(id, (client, device) =>
      this.withPassword(device, (password) => client.bootOrder(device.username, password)))
  }

  /** Only reorders what iLO lists; nothing can be added or left out. */
  async setBootOrder(id: unknown, input: unknown): Promise<string[]> {
    const wanted = Array.isArray(input) ? input.map(String) : []
    const device = this.storage.device(Number(id))
    return this.record(device, 'boot_order', (client) => this.withPassword(device, async (password) => {
      const current = await client.bootOrder(device.username, password)
      if ([...wanted].sort().join() !== [...current].sort().join()) throw new AppError('invalid_input')
      await client.setBootOrder(device.username, password, wanted)
      const now = await client.bootOrder(device.username, password)
      if (now.join() !== wanted.join()) throw new AppError('change_refused')
      return now
    }))
  }

  async events(id: unknown, input: unknown, sync: unknown): Promise<EventList> {
    const log = logName(input)
    const device = this.storage.device(Number(id))
    if (sync !== true) return this.storage.events(device.id, log)
    return this.read(device.id, (client) => this.syncLog(client, device.id, log))
  }

  /** The older API lists events with their text, oldest first, 30 to a page. */
  private async syncLog(client: IloClient, id: number, log: LogName): Promise<EventList> {
    const known = new Map(this.storage.events(id, log).events.map((e) => [e.number, e]))
    const path = LOG_PATHS[log]
    const first = await client.get(path)
    const size = list(first.Items).length
    const total = Number(first.Total) || size
    const last = size ? Math.ceil(total / size) : 1
    const fresh: IloEvent[] = []
    // Newest page first. The newest page is always saved again because iLO
    // updates repeated events in place; stop at the first page already known.
    for (let page = last; page > Math.max(0, last - MAX_PAGES); page--) {
      const items = list((page === 1 ? first : await client.get(`${path}?page=${page}`)).Items)
      const events = items.flatMap((item) => toEvent(item) ?? [])
      fresh.push(...events)
      if (events.length && events.every((e) => {
        const old = known.get(e.number)
        return old?.updated === e.updated && old.count === e.count
      })) break
    }
    this.storage.saveEvents(id, log, fresh, new Date())
    return this.storage.events(id, log)
  }

  /** Cannot be undone on iLO, so the newest events are saved here first. */
  async clearLog(id: unknown, input: unknown, confirmName: unknown): Promise<EventList> {
    const log = logName(input)
    const device = this.storage.device(Number(id))
    if (confirmName !== device.name) throw new AppError('confirm_name')
    return this.record(device, `clear_${log}`, async (client) => {
      await this.syncLog(client, device.id, log)
      const owner = log === 'IML' ? 'Systems' : 'Managers'
      await client.change('POST', `/redfish/v1/${owner}/1/LogServices/${log}/Actions/LogService.ClearLog/`, {})
      return this.syncLog(client, device.id, log).catch(() => this.storage.events(device.id, log))
    })
  }

  boot(id: unknown): Promise<BootStatus> {
    return this.read(id, async (client) => toBoot(await client.get(SYSTEM)))
  }

  async setBoot(id: unknown, target: unknown): Promise<BootStatus> {
    return this.record(this.storage.device(Number(id)), 'boot_once', async (client) => {
      const { supported } = toBoot(await client.get(SYSTEM))
      if (typeof target !== 'string' || !supported.includes(target)) throw new AppError('unsupported')
      // Setting the target to "None" also switches the override off; iLO
      // refuses a request that repeats that.
      await client.change('PATCH', SYSTEM, {
        Boot: target === 'None' ? { BootSourceOverrideTarget: 'None' } : { BootSourceOverrideTarget: target, BootSourceOverrideEnabled: 'Once' }
      })
      const now = toBoot(await client.get(SYSTEM))
      if (now.target !== target) throw new AppError('change_refused')
      return now
    })
  }

  /** Runs one change and keeps its result in the action history. */
  private async record<T>(device: Device, action: ActivityAction, work: (client: IloClient) => Promise<T>): Promise<T> {
    const activity = this.storage.startActivity(device, action)
    try {
      const result = await this.read(device.id, work)
      this.storage.updateActivity(activity, action === 'boot_once' || action === 'boot_order' ? 'done' : 'accepted')
      return result
    } catch (e) {
      this.storage.updateActivity(activity, 'failed', e instanceof AppError ? e.code : 'internal')
      throw e
    }
  }

  async console(id: unknown): Promise<ConsoleAccess> {
    if (this.closing) throw new AppError('internal')
    const device = this.storage.device(Number(id))
    const { client, endpoint } = await this.signIn(device)
    this.consoles.add(client)
    const close = async (): Promise<void> => {
      if (this.consoles.delete(client)) await client.close()
    }
    if (this.closing) {
      await close()
      throw new AppError('internal')
    }
    return { ...endpoint, name: device.name, fingerprint: device.fingerprint, token: client.consoleToken(), close }
  }

  powerStatus(id: unknown): PowerStatus {
    const device = this.storage.device(Number(id))
    const history = this.storage.activities(device.host)
    const active = this.powering.get(device.id)
    return { active: history.find((a) => a.id === active) ?? null, history }
  }

  media(id: unknown): Promise<VirtualMedia> {
    return this.read(id, async (client) => {
      const slots = (await this.slots(client)).map(({ slot }) => slot)
      this.matchOffers(Number(id), slots)
      const license = pick(await client.get('/redfish/v1/Managers/1/LicenseService/1/'), 'License')
      return { collectedAt: new Date().toISOString(), license: typeof license === 'string' ? license : null, slots }
    })
  }

  async insertMedia(id: unknown, kind: unknown, input: unknown, bootNext: unknown): Promise<VirtualMedia> {
    if (kind !== 'cd' && kind !== 'floppy') throw new AppError('invalid_input')
    const url = parseImageUrl(input, kind)
    // iLO reads the image, so the address must be on the LAN as well.
    await this.locateImage(url.hostname.replace(/^\[|\]$/g, ''))
    return this.changeMedia(id, kind, 'media_insert', async (client, path, slot) => {
      if (slot.inserted) throw new AppError('media_refused')
      await client.change('PATCH', path, { Image: url.href, Oem: { Hp: { BootOnNextServerReset: bootNext === true } } }, 'media')
    })
  }

  /** Like insertMedia, with an image file on this PC. */
  async insertImage(id: unknown, kind: unknown, path: string, bootNext: unknown): Promise<VirtualMedia> {
    if (kind !== 'cd' && kind !== 'floppy') throw new AppError('invalid_input')
    const device = this.storage.device(Number(id))
    const offer = await offerImage(path, kind, await this.locate(device.host))
    // Registered while the device queue is held, so a refresh cannot drop it too early.
    const keep = (): void => {
      const offers = this.offers.get(device.id) ?? new Map<MediaKind, ImageOffer>()
      offers.get(kind)?.stop()
      this.offers.set(device.id, offers.set(kind, offer))
    }
    try {
      return await this.changeMedia(id, kind, 'media_insert', async (client, slotPath, slot) => {
        if (slot.inserted) throw new AppError('media_refused')
        try {
          await client.change('PATCH', slotPath, { Image: offer.url, Oem: { Hp: { BootOnNextServerReset: bootNext === true } } }, 'media')
        } catch (e) {
          // iLO may have accepted it; the next refresh finds out.
          if (e instanceof AppError && e.code === 'media_unknown') keep()
          throw e
        }
        keep()
      })
    } finally {
      if (this.offers.get(device.id)?.get(kind) !== offer) offer.stop()
    }
  }

  imageProgress(id: unknown): { kind: MediaKind; read: number }[] {
    return [...(this.offers.get(Number(id)) ?? [])].map(([kind, offer]) => ({ kind, read: offer.sent() }))
  }

  /** True while an iLO depends on this app for an image. */
  servesImages(): boolean {
    return [...this.offers.values()].some((offers) => offers.size > 0)
  }

  /** Adds file details to the slots, and stops serving images iLO no longer uses. */
  private matchOffers(id: number, slots: MediaSlot[]): void {
    const offers = this.offers.get(id)
    for (const [kind, offer] of offers ?? []) {
      const slot = slots.find((s) => s.kind === kind && s.inserted && s.image === offer.url)
      if (slot) slot.file = { name: offer.name, size: offer.size, read: offer.sent() }
      else {
        offer.stop()
        offers?.delete(kind)
      }
    }
  }

  /** Ejects this PC's images, because their address stops working. */
  private async withdraw(id: number): Promise<void> {
    const offers = this.offers.get(id)
    for (const [kind, offer] of offers ?? []) {
      await this.changeMedia(id, kind, 'media_eject', async (client, path, slot) => {
        if (slot.image === offer.url) await this.eject(client, path)
      }).catch(() => {})
      offer.stop()
    }
    this.offers.delete(id)
  }

  private eject(client: IloClient, path: string): Promise<void> {
    return client.change('POST', `${path}Actions/Oem/Hp/HpiLOVirtualMedia.EjectVirtualMedia/`, {}, 'media')
  }

  async ejectMedia(id: unknown, kind: unknown): Promise<VirtualMedia> {
    if (kind !== 'cd' && kind !== 'floppy') throw new AppError('invalid_input')
    return this.changeMedia(id, kind, 'media_eject', (client, path) => this.eject(client, path))
  }

  private async changeMedia(
    id: unknown, kind: MediaKind, action: 'media_insert' | 'media_eject',
    change: (client: IloClient, path: string, slot: MediaSlot) => Promise<void>
  ): Promise<VirtualMedia> {
    await this.record(this.storage.device(Number(id)), action, async (client) => {
      const found = (await this.slots(client)).find(({ slot }) => slot.kind === kind)
      if (!found) throw new AppError('unsupported')
      await change(client, found.path, found.slot)
    })
    return this.media(id)
  }

  private async slots(client: IloClient): Promise<{ path: string; slot: MediaSlot }[]> {
    const found = []
    for (const path of memberPaths(await client.get(MEDIA))) {
      const slot = toMediaSlot(await client.get(path))
      if (slot) found.push({ path, slot })
    }
    return found
  }

  /** The typed password must match the one in use; iLO is not asked, so typos cannot lock the account. */
  private async confirmPassword(id: number, typed: unknown): Promise<void> {
    if (typeof typed !== 'string' || !timingSafeEqual(digest(typed), digest(await this.password(id)))) {
      throw new AppError('wrong_password')
    }
  }

  async power(id: unknown, input: unknown, password: unknown, confirmName: unknown): Promise<null> {
    const device = this.storage.device(Number(id))
    const action = POWER_ACTIONS.find((a) => a === input)
    if (!action) throw new AppError('invalid_input')
    if (FORCED.includes(action) && confirmName !== device.name) throw new AppError('confirm_name')
    await this.confirmPassword(device.id, password)
    if (this.powering.has(device.id)) throw new AppError('power_busy')

    const { type, from, to } = POWER[action]
    const activity = this.storage.startActivity(device, action)
    this.powering.set(device.id, activity)
    try {
      await this.read(device.id, async (client) => {
        if (firmwareAdvice(rootInfo(await client.root()).firmware) === 'vulnerable') throw new AppError('firmware_blocked')
        const system = await client.get(SYSTEM)
        const allowed = pick(system, 'Actions', '#ComputerSystem.Reset', 'ResetType@Redfish.AllowableValues')
        if (!Array.isArray(allowed) || !allowed.includes(type)) throw new AppError('unsupported')
        if (powerState(system) !== from) throw new AppError('power_state')
        await client.command(`${SYSTEM}Actions/ComputerSystem.Reset/`, { ResetType: type })
      })
    } catch (e) {
      this.powering.delete(device.id)
      this.storage.updateActivity(activity, 'failed', e instanceof AppError ? e.code : 'internal')
      throw e
    }
    if (to === null) {
      this.powering.delete(device.id)
      this.storage.updateActivity(activity, 'accepted')
    } else {
      this.storage.updateActivity(activity, 'waiting')
      const limit = action === 'shutdown' ? this.timing.shutdownMs : this.timing.confirmMs
      void this.confirm(device.id, activity, to, Date.now() + limit)
    }
    return null
  }

  /** Watches for the expected state; running out of time never escalates. */
  private async confirm(id: number, activity: number, expected: string, deadline: number): Promise<void> {
    let done = false
    while (!done && !this.closing && Date.now() < deadline) {
      await new Promise((next) => setTimeout(next, this.timing.pollMs))
      if (this.closing) break
      try {
        done = powerState(await this.read(id, (client) => client.get(SYSTEM))) === expected
      } catch { /* a missed reading is retried until the deadline */ }
    }
    this.powering.delete(id)
    if (!this.closing) this.storage.updateActivity(activity, done ? 'done' : 'unconfirmed')
  }

  /** Signs out everywhere; iLO 4 has a limited number of session slots. */
  async closeAll(): Promise<void> {
    await Promise.all([...this.offers.keys()].map((id) => this.withdraw(id)))
    this.closing = true
    for (const activity of this.powering.values()) this.storage.updateActivity(activity, 'unconfirmed')
    const consoles = [...this.consoles]
    this.consoles.clear()
    await Promise.all([
      ...[...this.clients.keys()].map((id) => this.disconnect(id)),
      ...consoles.map((client) => client.close())
    ])
  }

  /** Runs reads for one device in order on one shared session. */
  private read<T>(id: unknown, work: (client: IloClient, device: Device) => Promise<T>, typed?: string): Promise<T> {
    const key = Number(id)
    const run = async (): Promise<T> => {
      if (this.closing) throw new AppError('internal')
      const device = this.storage.device(key)
      if (typed !== undefined) await this.disconnect(key)
      const open = this.clients.get(key)
      if (open) {
        try {
          return await work(open, device)
        } catch (e) {
          await this.disconnect(key)
          // An expired session or a dropped idle connection gets one new login.
          if (!(e instanceof AppError) || !['auth_failed', 'unreachable'].includes(e.code)) throw e
        }
      }
      const client = await this.connect(device, typed)
      try {
        return await work(client, device)
      } catch (e) {
        await this.disconnect(key)
        throw e
      }
    }
    const result = (this.queues.get(key) ?? Promise.resolve()).then(run)
    this.queues.set(key, result.catch(() => {}))
    return result
  }

  private async connect(device: Device, typed?: string): Promise<IloClient> {
    const { client } = await this.signIn(device, typed)
    this.clients.set(device.id, client)
    return client
  }

  private async signIn(device: Device, typed?: string): Promise<{ client: IloClient; endpoint: Endpoint }> {
    // Never repeat a refused password on a timer: that could lock the account.
    if (typed === undefined && this.refused.has(device.id)) throw new AppError('auth_failed')
    const password = typed ?? (await this.password(device.id))
    const endpoint = await this.locate(device.host)
    const client = new IloClient(endpoint, device.fingerprint)
    try {
      await client.login(device.username, password)
    } catch (e) {
      await client.close()
      if (e instanceof AppError && e.code === 'auth_failed') {
        this.refused.add(device.id)
        this.remembered.delete(device.id)
      }
      throw e
    }
    this.refused.delete(device.id)
    if (typed !== undefined) {
      this.reportRefused.delete(device.id)
      this.remembered.set(device.id, typed)
      if (device.passwordSaved) this.storage.setSecret(device.id, await this.cipher.encrypt(typed))
    }
    return { client, endpoint }
  }

  private async disconnect(id: number): Promise<void> {
    const client = this.clients.get(id)
    this.clients.delete(id)
    await client?.close()
  }

  private async password(id: number): Promise<string> {
    const remembered = this.remembered.get(id)
    if (remembered !== undefined) return remembered
    const secret = this.storage.secret(id)
    if (!secret) throw new AppError('password_required')
    try {
      return await this.cipher.decrypt(secret)
    } catch {
      throw new AppError('password_required')
    }
  }
}
