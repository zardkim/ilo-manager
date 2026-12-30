import https from 'node:https'
import type { Duplex } from 'node:stream'
import tls from 'node:tls'
import { AppError, noAnswer } from './errors'

const TIMEOUT_MS = 15_000
const MAX_BODY = 5 * 1024 * 1024
const ROOT = '/redfish/v1/'
const LEGACY_ROOT = '/rest/v1/'
const XML = '/ribcl'

export interface Endpoint { ip: string; port?: number }
interface Reply { status: number; headers: Record<string, unknown>; body: unknown; text: string }

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  const code = (error as NodeJS.ErrnoException)?.code
  return code === 'ETIMEDOUT' ? new AppError('timeout') : noAnswer(error, 'unreachable')
}

/**
 * iLO 4 certificates are self-signed, 1024-bit and may carry invalid dates, so
 * the usual chain check cannot pass. Trust comes from an exact SHA-256 pin.
 */
function openSocket(
  { ip, port = 443 }: Endpoint,
  check: (fingerprint: string) => void,
  done: (error: Error | null, socket: tls.TLSSocket) => void
): tls.TLSSocket {
  const socket = tls.connect({ host: ip, port, rejectUnauthorized: false, minVersion: 'TLSv1.2' })
  let settled = false
  const finish = (error: Error | null): void => {
    if (settled) return
    settled = true
    socket.setTimeout(0)
    if (error) socket.destroy()
    done(error, socket)
  }
  socket.setTimeout(TIMEOUT_MS, () => finish(new AppError('timeout')))
  socket.once('error', (e) => finish(toAppError(e)))
  socket.once('close', () => finish(new AppError('unreachable')))
  socket.once('secureConnect', () => {
    try {
      const fingerprint = socket.getPeerCertificate().fingerprint256
      if (!fingerprint) throw new AppError('bad_response')
      check(fingerprint)
      finish(null)
    } catch (e) {
      finish(toAppError(e))
    }
  })
  return socket
}

/** Reads the certificate fingerprint without sending any HTTP request. */
export function readFingerprint(endpoint: Endpoint): Promise<string> {
  return new Promise((resolve, reject) => {
    let seen = ''
    openSocket(endpoint, (f) => { seen = f }, (error, socket) => {
      if (error) return reject(error)
      socket.on('error', () => {})
      socket.end()
      resolve(seen)
    })
  })
}

export class IloClient {
  private readonly agent: https.Agent
  private token: string | null = null
  private sessionPath: string | null = null

  constructor(private readonly endpoint: Endpoint, fingerprint: string) {
    this.agent = new https.Agent({ keepAlive: true, maxSockets: 1 })
    // The socket is handed over only after the pin matched, so no credentials
    // are ever written to an unapproved peer.
    this.agent.createConnection = (_options, callback) => {
      openSocket(
        endpoint,
        (seen) => { if (seen !== fingerprint) throw new AppError('fingerprint_mismatch') },
        (error, socket) => (callback as (e: Error | null, s: Duplex) => void)(error, socket)
      )
      return undefined
    }
  }

  private request(method: string, path: string, payload?: unknown): Promise<Reply> {
    const legacy = path.startsWith(LEGACY_ROOT)
    const xml = path === XML
    if (!legacy && !xml && !path.startsWith(ROOT)) return Promise.reject(new AppError('bad_response'))
    return new Promise((resolve, reject) => {
      const data = payload === undefined ? undefined : xml ? String(payload) : JSON.stringify(payload)
      const headers: Record<string, string | number> = xml ? {} : { Accept: 'application/json' }
      // With this header iLO 4 leaves out its older fields, such as fan speed.
      if (!legacy && !xml) headers['OData-Version'] = '4.0'
      if (data) {
        headers['Content-Type'] = xml ? 'text/xml' : 'application/json'
        headers['Content-Length'] = Buffer.byteLength(data)
      }
      if (this.token && !xml) headers['X-Auth-Token'] = this.token
      const { ip, port = 443 } = this.endpoint
      const req = https.request({ host: ip, port, path, method, headers, agent: this.agent }, (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > MAX_BODY) req.destroy(new AppError('bad_response'))
          else chunks.push(chunk)
        })
        res.on('error', (e) => reject(toAppError(e)))
        res.on('end', () => {
          clearTimeout(timer)
          const text = Buffer.concat(chunks).toString('utf8')
          let body: unknown = null
          try {
            body = JSON.parse(text)
          } catch { /* some replies have no JSON body */ }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body, text })
        })
      })
      const timer = setTimeout(() => req.destroy(new AppError('timeout')), TIMEOUT_MS)
      req.on('error', (e) => { clearTimeout(timer); reject(toAppError(e)) })
      req.end(data)
    })
  }

  async get(path: string): Promise<Record<string, unknown>> {
    const { status, body } = await this.request('GET', path)
    if (status === 401) throw new AppError('auth_failed')
    if (status === 403) throw new AppError('permission_denied')
    if (status === 404) throw new AppError('unsupported')
    // Redirects are never followed: they count as a bad response.
    if (status !== 200 || body === null || typeof body !== 'object') throw new AppError('bad_response')
    return body as Record<string, unknown>
  }

  /**
   * iLO's older XML interface, for the few things the REST one lacks. It has no
   * sessions, so each request carries the password. Only the fixed commands
   * below use it.
   */
  private async xml(username: string, password: string, mode: 'read' | 'write', command: string): Promise<string> {
    // Only what XML requires: iLO 4 does not decode references to other characters.
    const safe = (text: string): string => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)
    const { status, text } = await this.request('POST', XML,
      `<?xml version="1.0"?>\r\n<RIBCL VERSION="2.0"><LOGIN USER_LOGIN="${safe(username)}" PASSWORD="${safe(password)}">` +
      `<SERVER_INFO MODE="${mode}">${command}</SERVER_INFO></LOGIN></RIBCL>\r\n`)
    if (/MESSAGE\s*=\s*['"][^'"]*login/i.test(text)) throw new AppError('report_refused')
    if (/MESSAGE\s*=\s*['"][^'"]*privilege/i.test(text)) throw new AppError('permission_denied')
    if (status !== 200) throw new AppError('bad_response')
    return text
  }

  async healthReport(username: string, password: string): Promise<string> {
    const text = await this.xml(username, password, 'read', '<GET_EMBEDDED_HEALTH/>')
    if (!text.includes('</GET_EMBEDDED_HEALTH_DATA>')) throw new AppError('bad_response')
    return text
  }

  /** The lasting boot order in iLO's names, such as USB or NETWORK1. */
  async bootOrder(username: string, password: string): Promise<string[]> {
    const text = await this.xml(username, password, 'read', '<GET_PERSISTENT_BOOT/>')
    const found = /<PERSISTENT_BOOT>([\s\S]*?)<\/PERSISTENT_BOOT>/.exec(text)?.[1]
    const devices = [...(found ?? '').matchAll(/<DEVICE\s+value\s*=\s*"([\w.-]+)"/gi)].map((m) => m[1]!)
    if (!devices.length) throw new AppError('unsupported')
    return devices
  }

  /** Sent once. The names must come from bootOrder(). */
  async setBootOrder(username: string, password: string, devices: string[]): Promise<void> {
    if (!devices.every((d) => /^[\w.-]+$/.test(d))) throw new AppError('invalid_input')
    let text: string
    try {
      text = await this.xml(username, password, 'write',
        `<SET_PERSISTENT_BOOT>${devices.map((d) => `<DEVICE value="${d}"/>`).join('')}</SET_PERSISTENT_BOOT>`)
    } catch (e) {
      const known = e instanceof AppError && ['fingerprint_mismatch', 'report_refused', 'permission_denied'].includes(e.code)
      throw known ? e : new AppError('change_unknown')
    }
    const codes = [...text.matchAll(/STATUS\s*=\s*"(0x[0-9a-f]+)"/gi)].map((m) => Number(m[1]))
    if (!codes.length || codes.some((code) => code !== 0)) throw new AppError('change_refused')
  }

  /**
   * Sends a command exactly once. When the connection fails here the command
   * may still have arrived, so the caller must never repeat it.
   */
  async command(path: string, payload: unknown): Promise<void> {
    let status: number
    try {
      status = (await this.request('POST', path, payload)).status
    } catch (e) {
      throw e instanceof AppError && e.code === 'fingerprint_mismatch' ? e : new AppError('power_unknown')
    }
    if (status === 401 || status === 403) throw new AppError('permission_denied')
    if (status < 200 || status > 204) throw new AppError('power_refused')
  }

  /** Changes a setting once; the reason for a refusal comes from iLO. */
  async change(method: 'POST' | 'PATCH', path: string, payload: unknown, about: 'media' | 'change' = 'change'): Promise<void> {
    let reply: Reply
    try {
      reply = await this.request(method, path, payload)
    } catch (e) {
      throw e instanceof AppError && e.code === 'fingerprint_mismatch' ? e : new AppError(`${about}_unknown`)
    }
    if (reply.status >= 200 && reply.status <= 204) return
    if (reply.status === 401) throw new AppError('auth_failed')
    if (/LicenseKeyRequired/.test(JSON.stringify(reply.body))) throw new AppError('license_required')
    throw new AppError(reply.status === 403 ? 'permission_denied' : `${about}_refused`)
  }

  root(): Promise<Record<string, unknown>> {
    return this.get(ROOT)
  }

  async login(username: string, password: string): Promise<void> {
    const reply = await this.request('POST', `${ROOT}SessionService/Sessions/`, {
      UserName: username,
      Password: password
    })
    // iLO 4 2.82 answers a rejected login with 400, not 401.
    if ([400, 401, 403].includes(reply.status)) throw new AppError('auth_failed')
    const token = reply.headers['x-auth-token']
    if (reply.status !== 201 || typeof token !== 'string') throw new AppError('bad_response')
    this.token = token
    const location = reply.headers.location
    if (typeof location === 'string') {
      this.sessionPath = new URL(location, 'https://ilo.invalid').pathname
    }
  }

  /** Lets iLO's own console page use this session; never sent to the app's UI. */
  consoleToken(): string {
    if (!this.token) throw new AppError('auth_failed')
    return this.token
  }

  /** iLO has few session slots, so always release the one in use. */
  async close(): Promise<void> {
    try {
      if (this.token && this.sessionPath) await this.request('DELETE', this.sessionPath)
    } catch { /* the session expires on its own */ } finally {
      this.token = null
      this.sessionPath = null
      this.agent.destroy()
    }
  }
}
