import type { IconName } from './AppIcon.vue'

/** Icon of every item name in the text groups "info", "overview" and "hardware". */
export const ITEM_ICONS: Record<string, IconName> = {
  model: 'server', hostName: 'tag', cpu: 'system', memory: 'memory', bios: 'chip', firmware: 'chip', license: 'license',
  productId: 'tag', serial: 'barcode', uuid: 'barcode', backupRom: 'chip', activeRom: 'chip', bootblock: 'calendar',
  iloHealth: 'healthy', uid: 'bulb', tpm: 'lock', post: 'diagnostics', iloName: 'tag', ip: 'globe', linkLocal: 'link', iloTime: 'clock',
  user: 'user', source: 'list', login: 'clock', lastUse: 'clock',
  subsystem: 'list', status: 'healthy', redundancy: 'layers',
  speed: 'gauge', cores: 'system', technology: 'memory', l1: 'layers', l2: 'layers', l3: 'layers',
  ampStatus: 'healthy', ampConfigured: 'tools', ampSupported: 'list',
  location: 'pin', sockets: 'slot', total: 'memory', frequency: 'gauge', voltage: 'bolt',
  port: 'plug', device: 'server', mac: 'barcode', type: 'list', slot: 'slot', width: 'layers',
  name: 'tag', version: 'tag', description: 'note', test: 'diagnostics', notes: 'note',
  nic: 'plug', link: 'gauge', duplex: 'swap', autoNeg: 'update', dhcp: 'update', address: 'globe', mask: 'layers', gateway: 'gateway',
  dns: 'search', slaac: 'update', prefix: 'layers',
  sensor: 'thermometer', size: 'memory'
}

/** Icon of every section title in the text group "section". */
export const SECTION_ICONS: Record<string, IconName> = {
  details: 'list', sessions: 'user', subsystems: 'healthy', processor: 'system', protection: 'lock', memorySummary: 'memory',
  adapters: 'network', pciDevices: 'server', pciSlots: 'slot', controllers: 'disk', firmware: 'chip', software: 'note',
  iloStatus: 'healthy', selfTests: 'diagnostics', rom: 'chip', general: 'plug', ipv4: 'globe', ipv6: 'globe', ipv6Addresses: 'globe'
}

export const SYSTEM_TAB_ICONS = {
  summary: 'healthy', fans: 'fan', temperatures: 'thermometer', power: 'bolt', processors: 'system', memory: 'memory',
  network: 'network', devices: 'slot', storage: 'disk', firmware: 'chip', software: 'note'
} as const satisfies Record<string, IconName>

/** Rows that name a subsystem get its picture. */
export const SUBSYSTEM_ICONS: Record<string, IconName> = {
  BIOS_HARDWARE: 'chip', FANS: 'fan', TEMPERATURE: 'thermometer', POWER_SUPPLIES: 'bolt', BATTERY: 'battery',
  PROCESSOR: 'system', MEMORY: 'memory', NETWORK: 'network', STORAGE: 'disk', AMS: 'note'
}

/** Icon of a reported health or state; plain facts such as "Yes" have none. */
export function stateIcon(value: string | null): IconName | null {
  const state = (value ?? '').replace(/\W/g, '')
  if (/^(OK|GoodInUse|FinishedPost|Redundant|Preferred)$/.test(state)) return 'ok'
  if (/^(Warning|Degraded|NonRecoverable|NotRedundant)/.test(state)) return 'warning'
  if (/^(Critical|Failed)/.test(state)) return 'failed'
  if (state === 'Informational') return 'info'
  return null
}
