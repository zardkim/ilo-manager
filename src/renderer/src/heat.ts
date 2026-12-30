export interface HeatSensor { x: number; y: number; celsius: number }

/** iLO places its sensors on a grid of 16 by 16 points; y = 0 is the front. */
export const GRID = 15
/** Fixed ends, so a colour always means the same temperature. */
export const COOL = 25
export const HOT = 60

const STOPS: [number, number, number][] = [[64, 176, 166], [140, 220, 110], [250, 236, 110], [250, 160, 70], [225, 50, 40]]

const share = (celsius: number): number => Math.min(1, Math.max(0, (celsius - COOL) / (HOT - COOL)))

export function heatColor(celsius: number): string {
  const at = share(celsius) * (STOPS.length - 1)
  const low = Math.min(STOPS.length - 2, Math.floor(at))
  const mixed = STOPS[low]!.map((from, i) => Math.round(from + (STOPS[low + 1]![i]! - from) * (at - low)))
  return `rgb(${mixed.join(' ')})`
}

/** Estimate between sensors: nearer ones count more. Exact at a sensor. */
export function estimate(sensors: HeatSensor[], x: number, y: number): number {
  let [sum, weights] = [0, 0]
  for (const s of sensors) {
    const distance = (s.x - x) ** 2 + (s.y - y) ** 2
    if (distance === 0) return s.celsius
    sum += s.celsius / distance
    weights += 1 / distance
  }
  return sum / weights
}

export interface View { solid: boolean; back: boolean }

/** Screen position of a grid point; the near edge of the server is at the bottom. */
export function project({ solid, back }: View, x: number, y: number, celsius: number): [number, number] {
  const [across, depth] = back ? [GRID - x, GRID - y] : [x, y]
  return solid
    ? [150 + 26 * across - 9 * depth, 430 - 16 * depth - 190 * share(celsius)]
    : [100 + 24 * across, 430 - 24 * depth]
}
