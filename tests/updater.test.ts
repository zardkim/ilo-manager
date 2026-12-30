import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { isNewer, Updater } from '../src/main/updater'

const dir = mkdtempSync(join(tmpdir(), 'ilo-update-'))
const good = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')
const publicKey = good.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const installer = Buffer.alloc(200_000, 7)
const files = new Map<string, Buffer | string>()
let redirect = ''
let server: http.Server
let source = ''

/** Signs with the real release script, so app and script stay compatible. */
function publish(version: string, key = good.privateKey, name = `iLO-Manager-Setup-${version}.exe`, manifest = 'update.json'): void {
  const file = join(dir, name)
  writeFileSync(file, installer)
  writeFileSync(join(dir, 'key.pem'), key.export({ format: 'pem', type: 'pkcs8' }))
  execFileSync('node', ['scripts/sign-update.mjs', version, file, join(dir, 'key.pem'), join(dir, 'update.json')])
  files.set(`/latest/download/${manifest}`, readFileSync(join(dir, 'update.json')))
  files.set(`/download/v${version}/${name}`, installer)
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const body = files.get(req.url?.replace(/^\/moved/, '') ?? '')
    if (redirect && !req.url?.startsWith('/moved')) return res.writeHead(302, { location: redirect + req.url }).end()
    if (body === undefined) return res.writeHead(404).end()
    res.end(body)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  source = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.close(); rmSync(dir, { recursive: true }) })
beforeEach(() => { files.clear(); redirect = '' })
const updater = (current = '0.3.0', mac = false): Updater => new Updater(current, join(dir, 'updates'), source, publicKey, mac)

it('compares versions numerically', () => {
  expect(isNewer('0.10.0', '0.9.9')).toBe(true)
  expect(isNewer('0.3.0', '0.3.0')).toBe(false)
  expect(isNewer('0.2.9', '0.3.0')).toBe(false)
})

it('finds, downloads and verifies a newer release', async () => {
  publish('0.4.0')
  const u = updater()
  expect((await u.check()).available).toBe('0.4.0')
  const file = await u.download()
  expect(readFileSync(file).equals(installer)).toBe(true)
  expect(u.info().percent).toBe(100)
})

it('offers a Mac only the disk image, and Windows only the installer', async () => {
  publish('0.4.0', good.privateKey, 'iLO-Manager-0.4.0.dmg', 'update-mac.json')
  const u = updater('0.3.0', true)
  expect(await u.check()).toMatchObject({ available: '0.4.0', manual: true })
  expect(await u.download()).toMatch(/iLO-Manager-0\.4\.0\.dmg$/)
  await expect(updater().check()).rejects.toThrow('update_unavailable')
  publish('0.4.0', good.privateKey, 'iLO-Manager-Setup-0.4.0.exe', 'update-mac.json')
  await expect(updater('0.3.0', true).check()).rejects.toThrow('update_invalid')
})

it('ignores the same and older releases', async () => {
  publish('0.3.0')
  expect((await updater().check()).available).toBeNull()
  expect((await updater('0.5.0').check()).available).toBeNull()
})

it('refuses a manifest signed by another key', async () => {
  publish('0.4.0', other.privateKey)
  await expect(updater().check()).rejects.toThrow('update_invalid')
})

it('refuses and deletes a changed installer', async () => {
  publish('0.4.0')
  const u = updater()
  await u.check()
  const path = '/download/v0.4.0/iLO-Manager-Setup-0.4.0.exe'
  for (const bad of [Buffer.alloc(200_000, 8), Buffer.alloc(100, 7), Buffer.alloc(300_000, 7)]) {
    files.set(path, bad)
    await expect(u.download()).rejects.toThrow('update_invalid')
    expect(existsSync(join(dir, 'updates'))).toBe(false)
  }
})

it('follows a redirect on GitHub only, and reports a missing release', async () => {
  await expect(updater().check()).rejects.toThrow('update_unavailable')
  publish('0.4.0')
  redirect = '/moved'
  expect((await updater().check()).available).toBe('0.4.0')
  for (redirect of ['http://example.com', 'http://x.githubusercontent.com', 'https://githubusercontent.com.example.com', 'file://']) {
    await expect(updater().check()).rejects.toThrow('update_unavailable')
  }
})

it('stops when redirects do not end', async () => {
  const loop = http.createServer((_req, res) => res.writeHead(302, { location: '/again' }).end())
  await new Promise<void>((done) => loop.listen(0, '127.0.0.1', done))
  const u = new Updater('0.3.0', join(dir, 'updates'), `http://127.0.0.1:${(loop.address() as AddressInfo).port}`, publicKey, false)
  await expect(u.check()).rejects.toThrow('update_unavailable')
  loop.close()
})
