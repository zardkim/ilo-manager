import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import http from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { basename } from 'node:path'
import type { MediaKind } from '../shared/types'
import { AppError } from './errors'

export interface ImageOffer {
  name: string
  size: number
  url: string
  /** Bytes sent to iLO so far. */
  sent: () => number
  stop: () => void
}

/** Checks an image on this PC; iLO tells the kind of image by its extension. */
export async function readImage(path: string, kind: MediaKind): Promise<{ name: string; size: number }> {
  const found = await stat(path).catch(() => null)
  if (!found?.isFile() || found.size === 0 || !(kind === 'cd' ? /\.iso$/i : /\.img$/i).test(path)) throw new AppError('media_file')
  return { name: basename(path), size: found.size }
}

/** The address of this PC on the network that leads to the device. */
function addressToward(ip: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: ip, port, timeout: 5000 })
    const fail = (): void => { socket.destroy(); reject(new AppError('unreachable')) }
    socket.once('connect', () => {
      const address = socket.localAddress
      socket.destroy()
      if (address) resolve(address)
      else reject(new AppError('unreachable'))
    })
    socket.once('error', fail)
    socket.once('timeout', fail)
  })
}

/**
 * iLO has no room for an image: it reads it piece by piece from a web address
 * for as long as the server uses it. This offers one file at an unguessable
 * address, on one network card, to the address of that iLO only.
 */
export async function offerImage(path: string, kind: MediaKind, ilo: { ip: string; port?: number }): Promise<ImageOffer> {
  const { name, size } = await readImage(path, kind)
  const address = await addressToward(ilo.ip, ilo.port ?? 443)
  const target = `/${randomBytes(16).toString('hex')}/image.${kind === 'cd' ? 'iso' : 'img'}`
  let sent = 0

  const server = http.createServer((req, res) => {
    if (req.url !== target) return void res.writeHead(404).end()
    if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end()
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    let [start, end] = [0, size - 1]
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1])
        if (range[2]) end = Math.min(Number(range[2]), end)
      } else start = Math.max(0, size - Number(range[2]))
      if (start > end) return void res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
      res.statusCode = 206
    }
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Content-Length', end - start + 1)
    if (req.method === 'HEAD') return void res.end()
    const file = createReadStream(path, { start, end })
    file.on('data', (chunk) => { sent += chunk.length })
    file.on('error', () => res.destroy())
    res.on('close', () => file.destroy())
    file.pipe(res)
  })
  server.on('connection', (socket) => { if (socket.remoteAddress !== ilo.ip) socket.destroy() })
  await new Promise<void>((resolve, reject) => {
    server.once('error', () => reject(new AppError('internal')))
    server.listen(0, address, resolve)
  })
  const { port, family } = server.address() as AddressInfo
  return {
    name,
    size,
    url: `http://${family === 'IPv6' ? `[${address}]` : address}:${port}${target}`,
    sent: () => sent,
    stop: () => {
      server.close()
      server.closeAllConnections()
    }
  }
}
