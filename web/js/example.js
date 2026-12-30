import { startOf, step } from './calendar.js'

// what Grafana and Tessie would have answered about the made-up car, the same figures
// as the app's

export const health = { whenNew: 499, now: 479, perKm: 0.156 }

// easing from new down to where the health stands, with some noise
export const capacity = () => Array.from({ length: 48 }, (_, i) => {
  const km = 300 + i * 510 + 120 * Math.sin(i * 1.3)
  return { km, range: 499 - 20 * (1 - Math.exp(-km / 9000)) + 3.5 * Math.sin(i * 2.4) + 2 * Math.sin(i * 0.73) }
})

// a battery that lives between fifty and its limit at eighty
export const levels = () => Array.from({ length: 96 }, (_, i) => {
  const level = i + 5
  const spread = Math.exp(-(((level - 64) / 13) ** 2) / 2)
  const hours = level > 80 ? Math.exp(-(level - 80) / 6) : 14 * spread * (1 + 0.15 * Math.sin(level * 1.7)) + (level === 80 ? 40 : 0)
  return { level, seconds: hours * 3600 }
})

// a year and a half that follows the seasons, with one tyre a step behind last summer
export const tyres = () => Array.from({ length: 540 }, (_, i) => {
  const back = 539 - i, day = step('day', startOf('day', Date.now()), -back)
  const dayOfYear = Math.round((day - startOf('year', day)) / 864e5) + 1
  const bar = Math.round((2.95 + 0.15 * Math.cos((dayOfYear - 200) / 365 * 2 * Math.PI)) * 10) / 10
  return { day, bar: [bar, back >= 130 && back < 151 ? bar - 0.1 : bar, bar, bar] }
})

// a fast charge warms a cool battery by thirty degrees, a night at home by a few
export function temps(from, to) {
  const length = to - from, fast = length < 15e5, rows = []
  for (let at = -9e5; at <= length; at += Math.max(3e4, length / 300)) {
    const warmed = 1 - Math.exp(-Math.max(0, at) / (fast ? 6e5 : 72e5))
    const low = fast ? 14 + 32 * warmed : 21 + 4 * warmed
    rows.push([from + at, low, low + (fast ? 1 + 3 * warmed : 0.5)])
  }
  return rows
}
