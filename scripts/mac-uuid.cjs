// electron-builder "afterPack" hook. Every app on the same Electron version has
// the same executable UUID, and macOS tells apps apart by it: it can take this
// app for another one and block the local network without asking or listing it.
// So the main executable gets a UUID of its own before it is signed. See Apple
// TN3179 and electron/electron#55101.
const { createHash } = require('node:crypto')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const FAT = 0xcafebabe
const MACHO_64 = 0xfeedfacf
const LC_UUID = 0x1b

/** Changes the UUID of each processor type in place and returns the new ones. */
function setUuid(file, id) {
  const starts = file.readUInt32BE(0) === FAT
    ? Array.from({ length: file.readUInt32BE(4) }, (_, i) => file.readUInt32BE(8 + i * 20 + 8))
    : [0]
  return starts.map((start) => {
    if (file.readUInt32LE(start) !== MACHO_64) throw new Error('Not a 64-bit Mach-O executable')
    const cpu = file.readUInt32LE(start + 4)
    let at = start + 32
    for (let left = file.readUInt32LE(start + 16); left > 0; left--) {
      if (file.readUInt32LE(at) === LC_UUID) {
        // The same for every version, so that macOS keeps the user's choice.
        const uuid = createHash('sha256').update(`${id}:${cpu}`).digest().subarray(0, 16)
        uuid[6] = (uuid[6] & 0x0f) | 0x80
        uuid[8] = (uuid[8] & 0x3f) | 0x80
        uuid.copy(file, at + 8)
        return uuid.toString('hex')
      }
      at += file.readUInt32LE(at + 4)
    }
    throw new Error('The executable has no UUID')
  })
}

exports.setUuid = setUuid
exports.default = async ({ electronPlatformName, appOutDir, packager }) => {
  if (electronPlatformName !== 'darwin') return
  const name = packager.appInfo.productFilename
  const path = join(appOutDir, `${name}.app`, 'Contents', 'MacOS', name)
  const file = readFileSync(path)
  console.log('  • executable UUID', setUuid(file, packager.appInfo.id).join(' '))
  writeFileSync(path, file)
}
