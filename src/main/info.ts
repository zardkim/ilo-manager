import type { InfoCell, InfoSection, InfoTopic } from '../shared/types'
import { AppError } from './errors'
import { memberPaths, pick } from './normalize'

/** Reads only. `health` is iLO's own XML health report (see IloClient). */
export interface InfoSource {
  get(path: string): Promise<Record<string, unknown>>
  health(): Promise<string>
}

const SYSTEM = '/redfish/v1/Systems/1/'
const MANAGER = '/redfish/v1/Managers/1/'

/** iLO fills unknown fields with blanks, zeros or "N/A"; none of these is a value. */
const EMPTY = /^(n\/a|0\.0\.0\.0|::|null)?$/i
const cell = (value: unknown, extra: Omit<InfoCell, 'value'> = {}): InfoCell => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : typeof value === 'number' ? String(value) : ''
  return { value: EMPTY.test(text) ? null : text, ...extra }
}
const flag = (value: unknown): InfoCell =>
  ({ value: typeof value === 'boolean' ? (value ? 'Enabled' : 'Disabled') : null, group: 'state' })
const state = (value: unknown): InfoCell => cell(value, { group: 'state' })
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const facts = (title: string, values: Record<string, InfoCell>): InfoSection =>
  ({ title, facts: Object.entries(values).map(([key, value]) => ({ key, value })) })
const table = (title: string, columns: string[], rows: InfoCell[][], note?: string): InfoSection =>
  ({ title, columns, rows, note })

const decode = (text: string): string => text
  .replace(/&#(\d+);/g, (_all, code) => String.fromCodePoint(Number(code)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const blocks = (xml: string, tag: string): string[] =>
  [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1] ?? '')
const attribute = (xml: string, tag: string): string | undefined => {
  const found = xml.match(new RegExp(`<${tag}\\s+VALUE\\s*=\\s*"([^"]*)"`))?.[1]
  return found === undefined ? undefined : decode(found)
}

async function members(source: InfoSource, path: string): Promise<Record<string, unknown>[]> {
  const found = []
  try {
    for (const member of memberPaths(await source.get(path))) found.push(await source.get(member))
  } catch (e) {
    // Not every server model has every collection.
    if (!(e instanceof AppError) || e.code !== 'unsupported') throw e
  }
  return found
}

async function activePort(source: InfoSource): Promise<Record<string, unknown> | undefined> {
  const ports = await members(source, `${MANAGER}EthernetInterfaces/`)
  return ports.find((p) => pick(p, 'Oem', 'Hp', 'NICEnabled') === true) ?? ports[0]
}

const selfTests = (manager: unknown): unknown[] => array(pick(manager, 'Oem', 'Hp', 'iLOSelfTestResults'))
function iloHealth(manager: unknown): string | null {
  const found = selfTests(manager).map((test) => pick(test, 'Status'))
  if (!found.length) return null
  return found.every((s) => s === 'OK' || s === 'Informational') ? 'OK' : 'Degraded'
}

const TOPICS: Record<InfoTopic, (source: InfoSource) => Promise<InfoSection[]>> = {
  async overview(source) {
    const system = await source.get(SYSTEM)
    const manager = await source.get(MANAGER)
    const port = await activePort(source)
    const clock = await source.get(`${MANAGER}DateTime/`)
    const sessions = await members(source, '/redfish/v1/SessionService/Sessions/')
    const linkLocal = array(pick(port, 'IPv6Addresses')).map((a) => pick(a, 'Address'))
      .find((a) => typeof a === 'string' && /^fe80/i.test(a))
    return [
      facts('details', {
        productId: cell(pick(system, 'SKU')),
        serial: cell(pick(system, 'SerialNumber')),
        uuid: cell(pick(system, 'UUID')),
        backupRom: cell(pick(system, 'Oem', 'Hp', 'Bios', 'Backup', 'VersionString')),
        iloHealth: state(iloHealth(manager)),
        uid: state(pick(system, 'IndicatorLED')),
        tpm: state(pick(system, 'Oem', 'Hp', 'TrustedModules', 0, 'Status')),
        post: state(pick(system, 'Oem', 'Hp', 'PostState')),
        // By default the iLO host name contains the serial number.
        iloName: cell(pick(port, 'HostName')),
        ip: cell(pick(port, 'IPv4Addresses', 0, 'Address')),
        linkLocal: cell(linkLocal),
        iloTime: cell(pick(clock, 'DateTime'), { time: true })
      }),
      table('sessions', ['user', 'ip', 'source', 'login', 'lastUse'], sessions.map((s) => [
        cell(pick(s, 'UserName')),
        cell(pick(s, 'Oem', 'Hp', 'UserIP')),
        cell(pick(s, 'Oem', 'Hp', 'UserTag')),
        cell(pick(s, 'Oem', 'Hp', 'LoginTime'), { time: true }),
        cell(pick(s, 'Oem', 'Hp', 'AccessTime'), { time: true })
      ]))
    ]
  },

  async summary(source) {
    const report = blocks(await source.health(), 'HEALTH_AT_A_GLANCE').join('')
    const found = new Map<string, { STATUS?: string; REDUNDANCY?: string }>()
    for (const [, name, kind, value] of report.matchAll(/<([A-Z_]+)\s+(STATUS|REDUNDANCY)\s*=\s*"([^"]*)"/g)) {
      found.set(name!, { ...found.get(name!), [kind!]: value })
    }
    const system = await source.get(SYSTEM)
    const rows = [...found].map(([name, { STATUS, REDUNDANCY }]) =>
      [cell(name, { group: 'subsystem' }), state(STATUS), state(REDUNDANCY)])
    const agent = pick(system, 'Oem', 'Hp', 'DeviceDiscoveryComplete', 'AMSDeviceDiscovery')
    if (rows.length) rows.push([cell('AMS', { group: 'subsystem' }), state(agent), cell(null)])
    return [table('subsystems', ['subsystem', 'status', 'redundancy'], rows)]
  },

  async processors(source) {
    const report = blocks(await source.health(), 'PROCESSORS').join('')
    return blocks(report, 'PROCESSOR').map((p, index) => ({
      ...facts('processor', {
        model: cell(attribute(p, 'NAME')),
        status: state(attribute(p, 'STATUS')),
        speed: cell(attribute(p, 'SPEED')),
        cores: cell(attribute(p, 'EXECUTION_TECHNOLOGY')),
        technology: cell(attribute(p, 'MEMORY_TECHNOLOGY')),
        l1: cell(attribute(p, 'INTERNAL_L1_CACHE')),
        l2: cell(attribute(p, 'INTERNAL_L2_CACHE')),
        l3: cell(attribute(p, 'INTERNAL_L3_CACHE'))
      }),
      number: index + 1
    }))
  },

  async memory(source) {
    const report = blocks(await source.health(), 'MEMORY').join('')
    const summary = blocks(report, 'MEMORY_DETAILS_SUMMARY').join('')
    return [
      facts('protection', {
        ampStatus: cell(attribute(report, 'AMP_MODE_STATUS')),
        ampConfigured: cell(attribute(report, 'CONFIGURED_AMP_MODE')),
        ampSupported: cell(attribute(report, 'AVAILABLE_AMP_MODES'))
      }),
      table('memorySummary', ['location', 'sockets', 'total', 'frequency', 'voltage'],
        [...summary.matchAll(/<([A-Z]+_\d+)>([\s\S]*?)<\/\1>/g)].map(([, name, part]) => [
          cell(name!.replace('_', ' ')),
          cell(attribute(part!, 'NUMBER_OF_SOCKETS')),
          cell(attribute(part!, 'TOTAL_MEMORY_SIZE')),
          cell(attribute(part!, 'OPERATING_FREQUENCY')),
          cell(attribute(part!, 'OPERATING_VOLTAGE'))
        ]))
    ]
  },

  async network(source) {
    const report = blocks(await source.health(), 'NIC_INFORMATION').join('')
    return [table('adapters', ['port', 'device', 'location', 'mac', 'ip', 'status'],
      [...report.matchAll(/<(NIC|iLO)>([\s\S]*?)<\/\1>/g)].map(([, , nic]) => [
        cell(attribute(nic!, 'NETWORK_PORT')),
        cell(attribute(nic!, 'PORT_DESCRIPTION')),
        cell(attribute(nic!, 'LOCATION')),
        cell(attribute(nic!, 'MAC_ADDRESS')),
        cell(attribute(nic!, 'IP_ADDRESS')?.replace(/^Unknown$/, '')),
        state(attribute(nic!, 'STATUS'))
      ]), 'agent')]
  },

  async devices(source) {
    const devices = await members(source, `${SYSTEM}PCIDevices/`)
    const slots = await members(source, `${SYSTEM}PCISlots/`)
    return [
      table('pciDevices', ['device', 'type', 'location'], devices.map((d) =>
        [cell(pick(d, 'Name')), cell(pick(d, 'DeviceType')), cell(pick(d, 'DeviceLocation'))])),
      table('pciSlots', ['slot', 'type', 'width', 'status'], slots.map((s) => [
        cell(pick(s, 'Name')),
        cell(pick(s, 'Technology')),
        cell(pick(s, 'LinkLanes')),
        state(pick(s, 'Status', 'OperationalStatus', 0, 'Status'))
      ]))
    ]
  },

  async storage(source) {
    const controllers = [
      ...await members(source, `${SYSTEM}SmartStorage/ArrayControllers/`),
      ...await members(source, `${SYSTEM}SmartStorage/HostBusAdapters/`)
    ]
    return [table('controllers', ['device', 'location', 'firmware', 'status'], controllers.map((c) => [
      cell(pick(c, 'Model') ?? pick(c, 'Name')),
      cell(pick(c, 'Location')),
      cell(pick(c, 'FirmwareVersion', 'Current', 'VersionString')),
      state(pick(c, 'Status', 'Health'))
    ]), 'storage')]
  },

  async firmware(source) {
    const current = pick(await source.get(`${SYSTEM}FirmwareInventory/`), 'Current')
    const items = current && typeof current === 'object' ? Object.values(current).flatMap(array) : []
    return [table('firmware', ['name', 'version', 'location'], items.map((i) =>
      [cell(pick(i, 'Name')), cell(pick(i, 'VersionString')), cell(pick(i, 'Location'))]))]
  },

  async software(source) {
    const items = await members(source, `${SYSTEM}SoftwareInventory/`)
    return [table('software', ['name', 'version', 'description'], items.map((i) =>
      [cell(pick(i, 'Name')), cell(pick(i, 'VersionString') ?? pick(i, 'Version')), cell(pick(i, 'Description'))]), 'agent')]
  },

  async diagnostics(source) {
    const manager = await source.get(MANAGER)
    const bios = pick(await source.get(SYSTEM), 'Oem', 'Hp', 'Bios')
    return [
      facts('iloStatus', { iloHealth: state(iloHealth(manager)) }),
      table('selfTests', ['test', 'status', 'notes'], selfTests(manager).map((s) =>
        [cell(pick(s, 'SelfTestName')), state(pick(s, 'Status')), cell(pick(s, 'Notes'))])),
      facts('rom', {
        activeRom: cell(pick(bios, 'Current', 'VersionString')),
        backupRom: cell(pick(bios, 'Backup', 'VersionString')),
        bootblock: cell(pick(bios, 'Bootblock', 'Date'))
      })
    ]
  },

  async port(source) {
    const port = await activePort(source)
    const hp = pick(port, 'Oem', 'Hp')
    const speed = pick(port, 'SpeedMbps')
    const duplex = pick(port, 'FullDuplex')
    const stateful = pick(hp, 'DHCPv6', 'StatefulModeEnabled')
    const stateless = pick(hp, 'DHCPv6', 'StatelessModeEnabled')
    const dns = array(pick(port, 'NameServers')).filter((s) => typeof s === 'string' && !EMPTY.test(s)).join(', ')
    return [
      facts('general', {
        nic: state(pick(port, 'Name')),
        iloName: cell(pick(port, 'HostName')),
        mac: cell(pick(port, 'MACAddress')),
        link: cell(typeof speed === 'number' && speed > 0 ? `${speed} Mbps` : null),
        duplex: state(typeof duplex === 'boolean' ? (duplex ? 'Full' : 'Half') : null),
        autoNeg: flag(pick(port, 'AutoNeg'))
      }),
      facts('ipv4', {
        dhcp: flag(pick(hp, 'DHCPv4', 'Enabled')),
        address: cell(pick(port, 'IPv4Addresses', 0, 'Address')),
        mask: cell(pick(port, 'IPv4Addresses', 0, 'SubnetMask')),
        gateway: cell(pick(port, 'IPv4Addresses', 0, 'Gateway')),
        dns: cell(dns)
      }),
      facts('ipv6', {
        dhcp: state(stateful === true ? 'Enabled' : stateless === true ? 'Stateless' : stateful === false ? 'Disabled' : null),
        slaac: flag(pick(hp, 'IPv6', 'SLAACEnabled')),
        gateway: cell(pick(port, 'IPv6DefaultGateway'))
      }),
      table('ipv6Addresses', ['address', 'prefix', 'source', 'status'], array(pick(port, 'IPv6Addresses'))
        .filter((a) => cell(pick(a, 'Address')).value !== null)
        // A SLAAC address contains the MAC address.
        .map((a) => [cell(pick(a, 'Address')), cell(pick(a, 'PrefixLength')), cell(pick(a, 'AddressOrigin')), state(pick(a, 'AddressState'))]))
    ]
  }
}

export const readInfo = (topic: InfoTopic, source: InfoSource): Promise<InfoSection[]> => TOPICS[topic](source)
