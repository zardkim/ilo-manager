import { expect, it } from 'vitest'
import { COOL, estimate, heatColor, HOT, project } from '../src/renderer/src/heat'

it('shows a sensor exactly and stays within the readings elsewhere', () => {
  const sensors = [{ x: 3, y: 0, celsius: 37 }, { x: 10, y: 6, celsius: 55 }]
  expect(estimate(sensors, 10, 6)).toBe(55)
  for (const [x, y] of [[0, 0], [7, 3], [15, 15]] as const) {
    expect(estimate(sensors, x, y)).toBeGreaterThan(37)
    expect(estimate(sensors, x, y)).toBeLessThan(55)
  }
})

it('keeps colours fixed beyond both ends', () => {
  expect(heatColor(-5)).toBe(heatColor(COOL))
  expect(heatColor(120)).toBe(heatColor(HOT))
  expect(heatColor(COOL)).not.toBe(heatColor(HOT))
})

it('puts the near side at the bottom and hotter points higher', () => {
  const front = { solid: true, back: false }
  expect(project(front, 5, 0, 30)[1]).toBeGreaterThan(project(front, 5, 15, 30)[1])
  expect(project({ solid: true, back: true }, 5, 0, 30)[1]).toBeLessThan(project({ solid: true, back: true }, 5, 15, 30)[1])
  expect(project(front, 5, 5, 60)[1]).toBeLessThan(project(front, 5, 5, 30)[1])
  expect(project({ solid: false, back: false }, 5, 5, 60)).toEqual(project({ solid: false, back: false }, 5, 5, 30))
})
