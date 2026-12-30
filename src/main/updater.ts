import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { UpdateInfo } from '../shared/types'
import { AppError } from './errors'

/** The only address outside the LAN, and only used when the user asks for it. */
const SOURCE = 'https://github.com/zardkim/ilo-manager/releases'
const MAX_REDIRECTS = 5
const MAX_INSTALLER = 400 * 1024 * 1024
const IDLE_MS = 20_000

interface Release { version: string; file: string; sha256: string }

export function isNewer(candidate: string, current: string): boolean {
  const a = candidate.split('.').map(Number)
  const b = current.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return false
}

/** Finds this system's file in the release's SHA256SUMS; its name has the version. */
export function readSums(text: string, mac: boolean): Release {
  const name = mac ? /^iLO-Manager-(\d{1,5}\.\d{1,5}\.\d{1,5})\.dmg$/ : /^iLO-Manager-Setup-(\d{1,5}\.\d{1,5}\.\d{1,5})\.exe$/
  for (const line of text.split(/\r?\n/)) {
    const [, sha256, file] = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line) ?? []
    const version = file && name.exec(file)?.[1]
    if (sha256 && file && version) return { version, file, sha256 }
  }
  throw new AppError('update_invalid')
}

export class Updater {
  private available: Release | null = null
  private received = 0
  private size = 0

  constructor(
    private readonly current: string,
    private readonly folder: string,
    private readonly source = SOURCE,
    private readonly mac = process.platform === 'darwin'
  ) {}

  /** GitHub redirects to its file servers; no other server is followed. */
  private open(path: string): Promise<http.IncomingMessage> {
    const { origin } = new URL(this.source)
    const get = (url: URL, left: number): Promise<http.IncomingMessage> => new Promise((resolve, reject) => {
      const req = (url.protocol === 'https:' ? https : http).get(url, { headers: { 'User-Agent': 'iLO-Manager' } }, (res) => {
        if (res.statusCode === 200) return resolve(res)
        res.resume()
        const next = res.headers.location && URL.canParse(res.headers.location, url) ? new URL(res.headers.location, url) : null
        const known = next && (next.origin === origin || (next.protocol === 'https:' && next.hostname.endsWith('.githubusercontent.com')))
        if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0) && known && left > 0) return resolve(get(next, left - 1))
        reject(new AppError('update_unavailable'))
      })
      req.setTimeout(IDLE_MS, () => req.destroy(new AppError('update_unavailable')))
      req.on('error', () => reject(new AppError('update_unavailable')))
    })
    return get(new URL(this.source + path), MAX_REDIRECTS)
  }

  private async text(path: string): Promise<string> {
    const chunks: Buffer[] = []
    let size = 0
    try {
      for await (const chunk of await this.open(path)) {
        size += (chunk as Buffer).length
        if (size > 1_000_000) throw new Error()
        chunks.push(chunk as Buffer)
      }
    } catch (e) {
      throw e instanceof AppError ? e : new AppError('update_unavailable')
    }
    return Buffer.concat(chunks).toString('utf8')
  }

  async check(): Promise<UpdateInfo> {
    const release = readSums(await this.text('/latest/download/SHA256SUMS'), this.mac)
    // Older versions are ignored, so an update never downgrades.
    this.available = isNewer(release.version, this.current) ? release : null
    return this.info()
  }

  info(): UpdateInfo {
    return {
      current: this.current,
      manual: this.mac,
      available: this.available?.version ?? null,
      percent: this.size ? Math.min(100, Math.floor((this.received / this.size) * 100)) : 0
    }
  }

  /** Returns the path of an installer whose hash matched SHA256SUMS. */
  async download(): Promise<string> {
    const release = this.available
    if (!release) throw new AppError('update_unavailable')
    const target = join(this.folder, release.file)
    const partial = `${target}.part`
    this.received = this.size = 0
    await rm(this.folder, { recursive: true, force: true })
    await mkdir(this.folder, { recursive: true })
    const hash = createHash('sha256')
    const res = await this.open(`/download/v${release.version}/${release.file}`)
    this.size = Number(res.headers['content-length']) || 0
    const track = async function* (this: Updater, source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
      for await (const chunk of source) {
        this.received += chunk.length
        if (this.received > MAX_INSTALLER) throw new AppError('update_invalid')
        hash.update(chunk)
        yield chunk
      }
    }.bind(this)
    try {
      await pipeline(res, track, createWriteStream(partial))
      if (hash.digest('hex') !== release.sha256) throw new AppError('update_invalid')
      await rename(partial, target)
      return target
    } catch (e) {
      this.received = this.size = 0
      await rm(this.folder, { recursive: true, force: true })
      throw e instanceof AppError ? e : new AppError('update_unavailable')
    }
  }

  cleanUp(): Promise<void> {
    return rm(this.folder, { recursive: true, force: true })
  }
}

/** Starts the installer on its own; the app must quit right afterwards. */
export function startInstaller(file: string, allUsers: boolean): Promise<void> {
  // Without an Apple certificate macOS cannot replace the app by itself, so the
  // disk image is opened and the user drags the app over the old one.
  if (process.platform === 'darwin') return launch('/usr/bin/open', [file])
  // An all-users install needs the Windows permission prompt, so show the wizard.
  const args = allUsers ? ['--updated'] : ['--updated', '/S', '--force-run']
  return launch(file, args)
}

function launch(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.once('error', () => reject(new AppError('update_failed')))
    child.once('spawn', () => { child.unref(); resolve() })
  })
}
