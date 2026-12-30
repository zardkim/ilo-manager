// Usage: node scripts/sign-update.mjs <version> <installer> <private-key> <output>
import { createHash, createPrivateKey, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

const [version, installer, keyFile, output] = process.argv.slice(2)
const data = readFileSync(installer)
const payload = JSON.stringify({
  version, file: basename(installer), size: data.length, sha256: createHash('sha256').update(data).digest('hex')
})
const signature = sign(null, Buffer.from(payload), createPrivateKey(readFileSync(keyFile))).toString('base64')
writeFileSync(output, JSON.stringify({ payload, signature }) + '\n')
