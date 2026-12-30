import { describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { readInfo, type InfoSource } from '../src/main/info'
import en from '../src/locales/en.json'
import { INFO_TOPICS, type InfoSection } from '../src/shared/types'

/** Shaped like real iLO 4 2.82 replies; identifiers are made up. */
const REPORT = `<?xml version="1.0"?><RIBCL VERSION="2.23"><GET_EMBEDDED_HEALTH_DATA>
<PROCESSORS><PROCESSOR><LABEL VALUE = "Proc 1"/><NAME VALUE = " Intel(R) Xeon(R) CPU E3-1230 V2 @ 3.30GHz      "/><STATUS VALUE = "OK"/>
<SPEED VALUE = "3300 MHz"/><EXECUTION_TECHNOLOGY VALUE = "4/4 cores; 8 threads"/><INTERNAL_L3_CACHE VALUE = "8192 KB"/></PROCESSOR></PROCESSORS>
<MEMORY><ADVANCED_MEMORY_PROTECTION><AMP_MODE_STATUS VALUE = "Advanced ECC"/></ADVANCED_MEMORY_PROTECTION>
<MEMORY_DETAILS_SUMMARY><CPU_1><NUMBER_OF_SOCKETS VALUE = "2"/><TOTAL_MEMORY_SIZE VALUE = "16 GB"/></CPU_1></MEMORY_DETAILS_SUMMARY>
<MEMORY_DETAILS><CPU_1><SOCKET VALUE = "1"/></CPU_1></MEMORY_DETAILS></MEMORY>
<NIC_INFORMATION><NIC><NETWORK_PORT VALUE = "Port 1"/><PORT_DESCRIPTION VALUE = "iLO &amp; 4"/><LOCATION VALUE = "Embedded"/>
<MAC_ADDRESS VALUE = "00:00:5e:00:53:01"/><IP_ADDRESS VALUE = "Unknown"/><STATUS VALUE = "Disabled"/></NIC></NIC_INFORMATION>
<HEALTH_AT_A_GLANCE><BIOS_HARDWARE STATUS= "OK"/><FANS STATUS= "Degraded"/><FANS REDUNDANCY= "Not Redundant"/></HEALTH_AT_A_GLANCE>
</GET_EMBEDDED_HEALTH_DATA></RIBCL>`
const S = '/redfish/v1/Systems/1/'
const M = '/redfish/v1/Managers/1/'
const link = (...paths: string[]): object => ({ Members: paths.map((p) => ({ '@odata.id': p })) })
const REPLIES: Record<string, object> = {
  [S]: {
    SKU: '712317-371      ', SerialNumber: 'FAKE000001', UUID: 'fake-uuid', IndicatorLED: 'Off',
    Oem: { Hp: {
      Bios: { Current: { VersionString: 'J06 11/02/2015' }, Backup: { VersionString: 'J06 04/04/2019' }, Bootblock: { Date: '02/04/2012' } },
      DeviceDiscoveryComplete: { AMSDeviceDiscovery: 'NoAMS' }, PostState: 'FinishedPost', TrustedModules: [{ Status: 'NotPresent' }]
    } }
  },
  [M]: { Oem: { Hp: { iLOSelfTestResults: [{ SelfTestName: 'EEPROM', Status: 'OK', Notes: '' }, { SelfTestName: 'CPLDPAL0', Status: 'Informational', Notes: 'version 0x06' }] } } },
  [`${M}DateTime/`]: { DateTime: '2026-12-29T00:49:25Z' },
  [`${M}EthernetInterfaces/`]: link(`${M}EthernetInterfaces/2/`, `${M}EthernetInterfaces/1/`),
  [`${M}EthernetInterfaces/2/`]: { Name: 'Manager Shared Network Interface', Oem: { Hp: { NICEnabled: false } } },
  [`${M}EthernetInterfaces/1/`]: {
    Name: 'Manager Dedicated Network Interface', HostName: 'ILOFAKE', MACAddress: '00:00:5e:00:53:01', SpeedMbps: 1000, FullDuplex: true, AutoNeg: true,
    IPv4Addresses: [{ Address: '192.168.0.7', SubnetMask: '255.255.255.0', Gateway: '192.168.0.1' }],
    IPv6Addresses: [{ Address: 'FE80::1', PrefixLength: 64, AddressOrigin: 'SLAAC', AddressState: 'Preferred' }, { Address: '::' }],
    IPv6DefaultGateway: '::', NameServers: ['192.168.0.1', '0.0.0.0'],
    Oem: { Hp: { NICEnabled: true, DHCPv4: { Enabled: true }, DHCPv6: { StatefulModeEnabled: false, StatelessModeEnabled: true }, IPv6: { SLAACEnabled: true } } }
  },
  '/redfish/v1/SessionService/Sessions/': link('/redfish/v1/SessionService/Sessions/a/'),
  '/redfish/v1/SessionService/Sessions/a/': { UserName: 'admin', Oem: { Hp: { UserIP: '192.168.0.20', UserTag: 'REST', LoginTime: '2026-12-29T00:36:15Z' } } },
  [`${S}PCIDevices/`]: link(`${S}PCIDevices/1/`),
  [`${S}PCIDevices/1/`]: { Name: 'NIC Port 1', DeviceType: 'Ethernet', DeviceLocation: 'Embedded' },
  [`${S}PCISlots/`]: link(`${S}PCISlots/1/`),
  [`${S}PCISlots/1/`]: { Name: 'PCI-E Slot 1', Technology: 'PCIExpressGen3', LinkLanes: 'x16', Status: { OperationalStatus: [{ Status: 'Empty' }] } },
  [`${S}FirmwareInventory/`]: { Current: { SystemBMC: [{ Name: 'iLO', VersionString: '2.82 Feb 06 2023', Location: 'System Board' }], Other: [{ Name: 'NIC ', VersionString: 'N/A' }] } },
  [`${S}SoftwareInventory/`]: { 'Members@odata.count': 0 }
}
const source: InfoSource = {
  get: async (path) => {
    const reply = REPLIES[path]
    if (!reply) throw new AppError('unsupported')
    return reply as Record<string, unknown>
  },
  health: async () => REPORT
}
const values = (section: InfoSection | undefined): Record<string, string | null> =>
  Object.fromEntries((section?.facts ?? []).map((f) => [f.key, f.value.value]))
const rows = (section: InfoSection | undefined): (string | null)[][] => (section?.rows ?? []).map((r) => r.map((c) => c.value))

describe('information pages', () => {
  it('reads the health report', async () => {
    expect(rows((await readInfo('summary', source))[0])).toEqual(
      [['BIOS_HARDWARE', 'OK', null], ['FANS', 'Degraded', 'Not Redundant'], ['AMS', 'NoAMS', null]])
    expect(values((await readInfo('processors', source))[0])).toMatchObject(
      { model: 'Intel(R) Xeon(R) CPU E3-1230 V2 @ 3.30GHz', speed: '3300 MHz', l3: '8192 KB', l1: null })
    const memory = await readInfo('memory', source)
    expect(values(memory[0]).ampStatus).toBe('Advanced ECC')
    expect(rows(memory[1])).toEqual([['CPU 1', '2', '16 GB', null, null]])
    expect(rows((await readInfo('network', source))[0])).toEqual([['Port 1', 'iLO & 4', 'Embedded', '00:00:5e:00:53:01', null, 'Disabled']])
  })

  it('uses the active port and drops addresses that are not set', async () => {
    const [general, ipv4, ipv6, addresses] = await readInfo('port', source)
    expect(values(general)).toMatchObject({ nic: 'Manager Dedicated Network Interface', link: '1000 Mbps', duplex: 'Full' })
    expect(values(ipv4)).toMatchObject({ dhcp: 'Enabled', address: '192.168.0.7', dns: '192.168.0.1' })
    expect(values(ipv6)).toEqual({ dhcp: 'Stateless', slaac: 'Enabled', gateway: null })
    expect(rows(addresses)).toHaveLength(1)
  })

  it('shows empty lists for missing collections, but not for failed reads', async () => {
    expect(rows((await readInfo('storage', source))[0])).toEqual([])
    expect(rows((await readInfo('software', source))[0])).toEqual([])
    await expect(readInfo('storage', { ...source, get: async () => { throw new AppError('timeout') } })).rejects.toThrow('timeout')
  })

  it('never reports a health state it did not get', async () => {
    const empty: InfoSource = { get: async () => ({}), health: async () => '' }
    for (const topic of INFO_TOPICS) {
      for (const s of await readInfo(topic, empty)) {
        for (const c of [...(s.facts ?? []).map((f) => f.value), ...(s.rows ?? []).flat()]) expect(c.value, topic).toBeNull()
      }
    }
  })

  it('has a text for every title, key and state', async () => {
    for (const topic of INFO_TOPICS) {
      for (const s of await readInfo(topic, source)) {
        expect(en.section, topic).toHaveProperty(s.title)
        if (s.note) expect(en.infoNote).toHaveProperty(s.note)
        for (const key of [...(s.facts ?? []).map((f) => f.key), ...(s.columns ?? [])]) expect(en.info, topic).toHaveProperty(key)
        for (const row of s.rows ?? []) expect(row).toHaveLength(s.columns!.length)
        for (const c of [...(s.facts ?? []).map((f) => f.value), ...(s.rows ?? []).flat()]) {
          if (c.group && c.value) expect(en[c.group], topic).toHaveProperty(c.value.replace(/\W/g, ''))
        }
      }
    }
  })
})
