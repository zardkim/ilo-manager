import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { AppError } from './errors'

const lan = new BlockList()
lan.addSubnet('10.0.0.0', 8, 'ipv4')
lan.addSubnet('172.16.0.0', 12, 'ipv4')
lan.addSubnet('192.168.0.0', 16, 'ipv4')
lan.addSubnet('169.254.0.0', 16, 'ipv4')
lan.addSubnet('fc00::', 7, 'ipv6')
lan.addSubnet('fe80::', 10, 'ipv6')

export function isLanAddress(ip: string): boolean {
  const family = isIP(ip)
  // IPv4-mapped IPv6 is refused so that it cannot be used to blur the check.
  if (family === 0 || /^::ffff:/i.test(ip)) return false
  // macOS adds the interface to link-local addresses: fe80::1%en0
  return lan.check(ip.replace(/%.*$/, ''), family === 4 ? 'ipv4' : 'ipv6')
}

/** Accepts "192.168.0.7", "http://192.168.0.7/" or a host name; returns the host. */
export function parseHost(input: string): string {
  const text = input.trim()
  if (!text || text.length > 255) throw new AppError('invalid_input')
  if (isIP(text)) return text
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    throw new AppError('invalid_input')
  }
  if (url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new AppError('invalid_input')
  }
  return url.hostname.replace(/^\[|\]$/g, '')
}

/** An .iso or .img address for iLO to read, without sign-in details. */
export function parseImageUrl(input: unknown, kind: 'cd' | 'floppy'): URL {
  let url: URL
  try {
    url = new URL(typeof input === 'string' && input.length <= 500 ? input.trim() : '')
  } catch {
    throw new AppError('media_url')
  }
  const type = kind === 'cd' ? /\.iso$/i : /\.img$/i
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || !type.test(url.pathname)) {
    throw new AppError('media_url')
  }
  return url
}

type Lookup = (host: string) => Promise<{ address: string }[]>

/**
 * Resolves once and returns the checked IP; callers connect to that IP. A name
 * may also have public addresses, usually IPv6; those are never used.
 */
export async function resolveLan(host: string, resolver?: Lookup): Promise<string> {
  const addresses = await addressesOf(host, resolver)
  const local = addresses.filter(isLanAddress)
  const best = local.find((ip) => isIP(ip) === 4) ?? local[0]
  if (!best) throw notPrivate(host, addresses)
  return best
}

/** For a name that iLO resolves by itself: every address must be local. */
export async function requireLan(host: string, resolver?: Lookup): Promise<void> {
  const addresses = await addressesOf(host, resolver)
  if (!addresses.every(isLanAddress)) throw notPrivate(host, addresses)
}

async function addressesOf(host: string, resolver: Lookup = (h) => lookup(h, { all: true })): Promise<string[]> {
  if (isIP(host)) return [host]
  const found = await resolver(host).catch(() => [])
  if (!found.length) throw new AppError('host_not_found', host)
  return found.map((a) => a.address)
}

function notPrivate(host: string, addresses: string[]): AppError {
  return new AppError('not_private', isIP(host) ? host : `${host} → ${addresses.join(', ')}`)
}
