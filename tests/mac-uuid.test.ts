import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const { setUuid } = createRequire(import.meta.url)('../scripts/mac-uuid.cjs') as { setUuid(file: Buffer, id: string): string[] }

/** One 64-bit executable: a header, another command, then the UUID command. */
function slice(cpu: number, command = 0x1b): Buffer {
  const b = Buffer.alloc(96, 0xee)
  b.writeUInt32LE(0xfeedfacf, 0)
  b.writeUInt32LE(cpu, 4)
  b.writeUInt32LE(2, 16)
  b.writeUInt32LE(0x2, 32); b.writeUInt32LE(16, 36)
  b.writeUInt32LE(command, 48); b.writeUInt32LE(24, 52)
  return b
}
function universal(): Buffer {
  const head = Buffer.alloc(128)
  head.writeUInt32BE(0xcafebabe, 0); head.writeUInt32BE(2, 4)
  head.writeUInt32BE(128, 16); head.writeUInt32BE(224, 36)
  return Buffer.concat([head, slice(1), slice(2)])
}

it('gives each processor type its own lasting UUID and changes nothing else', () => {
  const before = universal()
  const file = Buffer.from(before)
  const uuids = setUuid(file, 'app.one')
  expect(new Set(uuids).size).toBe(2)
  for (const [i, start] of [128, 224].entries()) {
    expect(file.subarray(start + 56, start + 72).toString('hex')).toBe(uuids[i])
    before.copy(file, start + 56, start + 56, start + 72)
  }
  expect(file.equals(before)).toBe(true)
  expect(setUuid(universal(), 'app.one')).toEqual(uuids)
  expect(setUuid(universal(), 'app.two')).not.toEqual(uuids)
  expect(setUuid(slice(1), 'app.one')).toEqual([uuids[0]])
})

it('stops the build when there is no UUID to change', () => {
  expect(() => setUuid(slice(1, 0x3), 'app.one')).toThrow('no UUID')
  expect(() => setUuid(Buffer.alloc(96), 'app.one')).toThrow('Mach-O')
})
