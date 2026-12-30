import { describe, expect, it } from 'vitest'
import { noAnswer } from '../src/main/errors'
import { isLanAddress, parseHost, requireLan, resolveLan } from '../src/main/lan'

describe('LAN restriction', () => {
  it.each(['192.168.0.7', '10.1.2.3', '172.16.0.1', '172.31.255.255', '169.254.1.1', 'fd00::1', 'fe80::1', 'fe80::1%en0'])(
    'accepts %s', (ip) => expect(isLanAddress(ip)).toBe(true))
  it.each(['8.8.8.8', '172.32.0.1', '192.169.0.1', '127.0.0.1', '0.0.0.0', '::1', '2001:4860::8888', '::ffff:8.8.8.8', '::ffff:192.168.0.7', 'nas'])(
    'refuses %s', (ip) => expect(isLanAddress(ip)).toBe(false))

  it('extracts the host from pasted addresses', () => {
    expect(parseHost(' http://192.168.0.7/ ')).toBe('192.168.0.7')
    expect(parseHost('ilo.local')).toBe('ilo.local')
    expect(parseHost('[fd00::1]')).toBe('fd00::1')
  })
  it('points to the Mac permission only on a Mac', () => {
    const error = Object.assign(new Error(), { code: 'EHOSTUNREACH' })
    expect(noAnswer(error, 'unreachable', 'darwin').code).toBe('mac_blocked')
    expect(noAnswer(error, 'unreachable', 'win32').code).toBe('unreachable')
    expect(noAnswer(new Error(), 'unreachable', 'darwin').code).toBe('unreachable')
  })
  it.each(['', 'http://a:b@192.168.0.7', '192.168.0.7:8443', '192.168.0.7/x', 'ftp://192.168.0.7'])(
    'refuses input %j', (text) => expect(() => parseHost(text)).toThrow('invalid_input'))

  it('connects only to a local address of a name', async () => {
    const mixed = async (): Promise<{ address: string }[]> => [{ address: '2001:4860::8888' }, { address: 'fe80::1%en0' }, { address: '192.168.0.7' }]
    await expect(resolveLan('x', mixed)).resolves.toBe('192.168.0.7')
    await expect(requireLan('x', mixed)).rejects.toThrow('not_private')
    await expect(resolveLan('x', async () => [{ address: '8.8.8.8' }])).rejects.toMatchObject({ code: 'not_private', detail: 'x → 8.8.8.8' })
    await expect(resolveLan('100.64.0.1')).rejects.toMatchObject({ code: 'not_private', detail: '100.64.0.1' })
    await expect(resolveLan('x', async () => { throw new Error() })).rejects.toThrow('host_not_found')
    await expect(resolveLan('x', async () => [{ address: '10.0.0.5' }])).resolves.toBe('10.0.0.5')
  })
})
