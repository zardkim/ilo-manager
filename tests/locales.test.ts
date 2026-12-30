import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import en from '../src/locales/en.json'
import ko from '../src/locales/ko.json'
import { ITEM_ICONS, SECTION_ICONS } from '../src/renderer/src/icons'
import { ERROR_CODES } from '../src/shared/types'

function flatten(node: object, prefix = ''): Record<string, string> {
  return Object.entries(node).reduce<Record<string, string>>((all, [key, value]) =>
    typeof value === 'string' ? { ...all, [prefix + key]: value } : { ...all, ...flatten(value, `${prefix}${key}.`) }, {})
}
const E = flatten(en)
const K = flatten(ko)
const slots = (s: string | undefined): string[] => (s?.match(/\{\w+\}/g) ?? []).sort()

describe('translations', () => {
  it('has the same non-empty keys and placeholders', () => {
    expect(Object.keys(K).sort()).toEqual(Object.keys(E).sort())
    for (const key of Object.keys(E)) {
      expect(K[key], key).toBeTruthy()
      expect(E[key], key).toBeTruthy()
      expect(slots(K[key]), key).toEqual(slots(E[key]))
    }
  })
  it('covers every error code', () => {
    expect(Object.keys(ko.error).sort()).toEqual([...ERROR_CODES].sort())
  })
  it('has an icon for every item and section, and a screenshot in both languages and themes', () => {
    expect(Object.keys(ko.info).filter((key) => !ITEM_ICONS[key])).toEqual([])
    expect(Object.keys(ko.section).filter((key) => !SECTION_ICONS[key])).toEqual([])
    const shots = readdirSync('src/renderer/src/help')
    const names = [...readFileSync('src/renderer/src/HelpPage.vue', 'utf8').matchAll(/shot: '(\w+)'/g)].map((m) => m[1])
    expect(names.length).toBeGreaterThan(5)
    for (const name of names) {
      for (const kind of ['ko-light', 'ko-dark', 'en-light', 'en-dark']) expect(shots).toContain(`${name}-${kind}.webp`)
    }
  })
  it('defines every literal key the UI uses, and hardcodes no Korean text', () => {
    const dir = 'src/renderer/src/'
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.vue'))) {
      const source = readFileSync(dir + file, 'utf8')
      for (const [, key] of source.matchAll(/\bt\('([^']+)'/g)) expect(E, `${file}: ${key}`).toHaveProperty([key!])
      expect(source.replace('한국어', ''), file).not.toMatch(/[가-힣]/)
    }
  })
})
