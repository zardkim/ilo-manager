import type { BootStatus, Hardware, IloEvent, MediaSlot, Overview } from '../shared/types'

/** Reads a nested value; anything missing becomes undefined. */
export function pick(source: unknown, ...path: (string | number)[]): unknown {
  let current = source
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined
    current = (current as Record<string | number, unknown>)[key]
  }
  return current
}

const text = (...values: unknown[]): string | null => {
  const found = values.find((v) => typeof v === 'string' && v.trim() !== '')
  return typeof found === 'string' ? found.trim() : null
}
const number = (...values: unknown[]): number | null => {
  const found = values.find((v) => typeof v === 'number' && Number.isFinite(v))
  return typeof found === 'number' ? found : null
}

export function rootInfo(root: unknown): { managerType: string | null; firmware: string | null } {
  const manager = pick(root, 'Oem', 'Hp', 'Manager', 0)
  return {
    managerType: text(pick(manager, 'ManagerType')),
    firmware: text(pick(manager, 'ManagerFirmwareVersion'))
  }
}

export function firmwareAdvice(version: string | null): Overview['firmwareAdvice'] {
  const match = version?.match(/(\d+)\.(\d+)/)
  if (!match) return 'unknown'
  const value = Number(match[1]) * 100 + Number(match[2])
  if (value < 253) return 'vulnerable'
  return value < 282 ? 'update_recommended' : 'ok'
}

export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
/** iLO reports 0 for thresholds and speeds it does not have. */
const positive = (value: unknown): number | null => {
  const n = number(value)
  return n !== null && n > 0 ? n : null
}
const present = (item: unknown): boolean => pick(item, 'Status', 'State') !== 'Absent'
const health = (item: unknown): string | null => text(pick(item, 'Status', 'Health'))

export function memberPaths(collection: unknown): string[] {
  return list(pick(collection, 'Members')).map((m) => pick(m, '@odata.id')).filter((p) => typeof p === 'string')
}

export function toMemory(dimm: unknown): Hardware['memory'][number] {
  const size = positive(pick(dimm, 'SizeMB'))
  return {
    slot: (text(pick(dimm, 'SocketLocator'), pick(dimm, 'Name')) ?? '?').replace(/\s+/g, ' '),
    sizeGiB: size === null ? null : size / 1024,
    type: text(pick(dimm, 'DIMMType')),
    mhz: positive(pick(dimm, 'MaximumFrequencyMHz')),
    status: text(pick(dimm, 'DIMMStatus'))
  }
}

/** iLO calls these millimetres, but they are points on a 16 by 16 grid. */
function gridPoint(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 15 ? value : null
}

export function toHardware(thermal: unknown, power: unknown, memory: Hardware['memory'], now: Date): Hardware {
  return {
    collectedAt: now.toISOString(),
    temperatures: list(pick(thermal, 'Temperatures')).filter(present).flatMap((t) => {
      const celsius = number(pick(t, 'ReadingCelsius'), pick(t, 'CurrentReading'))
      if (celsius === null) return []
      return [{
        name: text(pick(t, 'Name')) ?? '?',
        place: text(pick(t, 'PhysicalContext')),
        celsius,
        critical: positive(pick(t, 'UpperThresholdCritical')),
        fatal: positive(pick(t, 'UpperThresholdFatal')),
        health: health(t),
        x: gridPoint(pick(t, 'Oem', 'Hp', 'LocationXmm')),
        y: gridPoint(pick(t, 'Oem', 'Hp', 'LocationYmm'))
      }]
    }),
    fans: list(pick(thermal, 'Fans')).filter(present).map((f) => ({
      name: text(pick(f, 'FanName'), pick(f, 'Name')) ?? '?',
      percent: pick(f, 'Units') === 'Percent' ? number(pick(f, 'CurrentReading')) : null,
      health: health(f)
    })),
    powerSupplies: list(pick(power, 'PowerSupplies')).filter(present).map((s, i) => ({
      name: `PSU ${number(pick(s, 'Oem', 'Hp', 'BayNumber')) ?? i + 1}`,
      health: health(s)
    })),
    memory
  }
}

export function toEvent(entry: unknown): IloEvent | null {
  const id = number(pick(entry, 'Oem', 'Hp', 'EventNumber'))
  if (id === null) return null
  return {
    number: id,
    created: text(pick(entry, 'Created')),
    updated: text(pick(entry, 'Oem', 'Hp', 'Updated')),
    severity: text(pick(entry, 'Severity')),
    message: text(pick(entry, 'Message')) ?? '',
    count: positive(pick(entry, 'Number')),
    kind: number(pick(entry, 'Oem', 'Hp', 'Class'))
  }
}

export function toBoot(system: unknown): BootStatus {
  const boot = pick(system, 'Boot')
  const active = pick(boot, 'BootSourceOverrideEnabled') !== 'Disabled'
  return {
    target: (active && text(pick(boot, 'BootSourceOverrideTarget'))) || 'None',
    supported: list(pick(boot, 'BootSourceOverrideSupported')).filter((s) => typeof s === 'string')
  }
}

export const powerState = (system: unknown): string | null =>
  text(pick(system, 'PowerState'), pick(system, 'Power'))

export function toOverview(root: unknown, system: unknown, manager: unknown, now: Date): Overview {
  const firmware = rootInfo(root).firmware
  return {
    collectedAt: now.toISOString(),
    model: text(pick(system, 'Model')),
    hostName: text(pick(system, 'HostName')),
    power: powerState(system),
    health: text(pick(system, 'Status', 'Health'), pick(system, 'Status', 'HealthRollUp')),
    bios: text(pick(system, 'BiosVersion'), pick(system, 'Oem', 'Hp', 'Bios', 'Current', 'VersionString')),
    cpuModel: text(pick(system, 'ProcessorSummary', 'Model'), pick(system, 'Processors', 'ProcessorFamily')),
    cpuCount: number(pick(system, 'ProcessorSummary', 'Count'), pick(system, 'Processors', 'Count')),
    memoryGiB: number(
      pick(system, 'MemorySummary', 'TotalSystemMemoryGiB'),
      pick(system, 'Memory', 'TotalSystemMemoryGB')
    ),
    firmware,
    license: text(pick(manager, 'Oem', 'Hp', 'License', 'LicenseString')),
    firmwareAdvice: firmwareAdvice(firmware)
  }
}

export function toMediaSlot(data: unknown): MediaSlot | null {
  const types = pick(data, 'MediaTypes')
  if (!Array.isArray(types)) return null
  const kind = types.includes('CD') ? 'cd' : types.includes('Floppy') ? 'floppy' : null
  if (!kind) return null
  const image = pick(data, 'Image')
  return {
    kind,
    inserted: pick(data, 'Inserted') === true,
    connected: !['NotConnected', undefined, null].includes(pick(data, 'ConnectedVia') as string),
    // Never show sign-in details somebody put into the address.
    image: typeof image === 'string' && image ? image.replace(/\/\/[^/@]*@/, '//') : null,
    readOnly: pick(data, 'WriteProtected') === true,
    bootNext: pick(data, 'Oem', 'Hp', 'BootOnNextServerReset') === true,
    file: null
  }
}
