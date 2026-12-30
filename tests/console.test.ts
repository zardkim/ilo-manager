import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { expect, it, vi } from 'vitest'
import { authority, consoleRequest, openTunnel } from '../src/main/console'

vi.mock('electron', () => ({}))

it('allows only the registered iLO, and no power command', () => {
  const check = (url: string, method = 'GET'): string => consoleRequest(method, url, '192.168.0.7')
  expect(check('https://192.168.0.7/irc.html')).toBe('allow')
  expect(check('wss://192.168.0.7/wss/ircport')).toBe('allow')
  expect(check('data:image/png;base64,AA')).toBe('allow')
  expect(check('https://192.168.0.7/json/host_power')).toBe('allow')
  expect(check('https://192.168.0.7/json/host_power', 'POST')).toBe('power')
  for (const url of ['http://192.168.0.7/', 'https://192.168.0.70/', 'https://192.168.0.7:8443/', 'https://example.com/', 'file:///etc/passwd']) {
    expect(check(url)).toBe('block')
  }
})

it('tunnels to one destination and refuses any other', async () => {
  const echo = net.createServer((s) => s.pipe(s))
  await new Promise<void>((done) => echo.listen(0, '127.0.0.1', done))
  const target = { ip: '127.0.0.1', port: (echo.address() as AddressInfo).port }
  const tunnel = await openTunnel(target)
  const connect = (path: string): Promise<{ status?: number; socket: net.Socket }> => new Promise((done, fail) => {
    const req = http.request({ host: '127.0.0.1', port: tunnel.port, method: 'CONNECT', path })
    req.on('connect', (res, socket) => done({ status: res.statusCode, socket: socket as net.Socket }))
    req.on('error', fail)
    req.end()
  })
  const good = await connect(authority(target))
  expect(good.status).toBe(200)
  good.socket.write('ping')
  expect(String(await new Promise((done) => good.socket.once('data', done)))).toBe('ping')
  const bad = await connect('127.0.0.1:1')
  expect(bad.status).toBe(403)
  bad.socket.destroy()
  const closed = new Promise((done) => good.socket.once('close', done))
  good.socket.on('error', () => {})
  tunnel.close()
  await closed
  echo.close()
})
