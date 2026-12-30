import { sum } from './model.js'

// what the battery and the tyres have come to over the years

export const degradation = health => health?.whenNew > 0 ? Math.max(0, 100 - health.now * 100 / health.whenNew) : null

// the middle of the readings around each one, ten to a side where there are that many,
// so that one odd charge cannot bend the line
export function trend(points) {
  if (points.length < 9) return []
  return points.map((p, i) => {
    const around = points.slice(Math.max(0, i - 10), i + 11).map(q => q.y).sort((a, b) => a - b)
    return { x: p.x, y: around[Math.floor(around.length / 2)] }
  })
}

const held = times => sum(times.map(t => t.seconds))

export const levelShare = (times, keep) => held(times) > 0 ? held(times.filter(t => keep(t.level))) * 100 / held(times) : null

// a step runs from just above its lower edge up to and with its upper one, so eighty,
// where most people stop charging, counts below the line
export function levelBands(times) {
  return Array.from({ length: 20 }, (_, i) => {
    const from = i * 5, to = from + 5
    const inside = level => Math.min(95, Math.max(0, Math.floor((level - 1) / 5) * 5)) === from
    return { from, to, share: levelShare(times, inside), outside: to <= 20 || from >= 80 }
  })
}

// the weather moves all four together, and a tyre that loses air falls behind the rest:
// 0.2 bar under the middle one of the other three on three of the last seven days. the
// middle one, since one overfilled tyre lifts their mean
export function drift(days) {
  let found = null
  for (let wheel = 0; wheel < 4; wheel++) {
    const gaps = days.slice(-7).map(({ bar }) => bar.filter((_, i) => i !== wheel).sort((a, b) => a - b)[1] - bar[wheel])
    const low = gaps.filter(gap => gap >= 0.199)
    if (low.length < 3) continue
    const gap = sum(low) / low.length
    if (!found || low.length > found.days || (low.length === found.days && gap > found.gap)) found = { wheel, days: low.length, gap }
  }
  return found
}

// a week's mean for each tyre. the readings step by 0.1 bar and flip between two steps
// from one day to the next, which buries the shape
export function smoothed(days) {
  return days.map(({ day }, i) => {
    const week = days.slice(Math.max(0, i - 6), i + 1)
    return { day, bar: [0, 1, 2, 3].map(wheel => sum(week.map(d => d.bar[wheel])) / week.length) }
  })
}
