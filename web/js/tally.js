import { driven, driveConsumption, partIsDC, sum } from './model.js'
import { startOf, step, daysBetween } from './calendar.js'
import * as f from './format.js'

// the sums behind the statistics. a log is every drive and every charge there is, the
// charges joined the way the timeline joins them, so an evening on the cable counts
// once and lands on the day it started

const bucket = start => ({ start, km: 0, minutes: 0, drives: 0, used: null, range: 0, added: 0, cost: 0, charges: 0 })

export function buckets({ drives, groups }, unit, from = -Infinity, to = Infinity) {
  const found = new Map()
  const at = time => {
    const start = startOf(unit, time)
    if (!found.has(start)) found.set(start, bucket(start))
    return found.get(start)
  }
  const inside = time => time >= from && time < to
  for (const d of drives) {
    if (!inside(d.start_date)) continue
    const b = at(d.start_date)
    b.km += driven(d)
    b.minutes += d.duration_min ?? 0
    b.drives++
    // teslamateapi leaves the energy out where no range was lost
    if (d.energy_consumed_net != null) b.used += d.energy_consumed_net
    b.range += d.range_rated?.range_diff ?? 0
  }
  for (const g of groups) {
    if (!inside(g.start)) continue
    const b = at(g.start)
    b.added += g.added ?? 0
    b.cost += g.cost ?? 0
    b.charges++
  }
  return [...found.values()].sort((a, b) => b.start - a.start)
}

export function total(list, start) {
  const t = bucket(start)
  for (const b of list) {
    for (const key of Object.keys(t)) if (key !== 'start' && b[key] != null) t[key] += b[key]
  }
  return t
}

// TeslaMate's way of adding it up: all the distance over all the range lost
export const bucketEfficiency = b => b.km > 0 && b.range > 0 ? b.km / b.range * 100 : null

// a period against the one before it and the same one a year earlier. one still running
// is held against the same stretch of the others, or half a month would always read as
// a quiet one. without a unit it is a span somebody picked
export function comparison(log, { from, to, unit }, now = Date.now()) {
  const starts = [...log.drives.map(d => d.start_date), ...log.groups.map(g => g.start)]
  if (!starts.length) return null
  // a period the log only partly covers would show a rise that is just the log starting
  const logStart = startOf('day', starts.reduce((a, b) => Math.min(a, b)))
  const running = to > now
  const days = daysBetween(from, now), intoDay = now - startOf('day', now)

  const column = (start, end) => {
    if (start < logStart) return null
    const cut = running ? Math.min(end, step('day', start, days) + intoDay) : end
    return { from: start, to: end, unit, ...total(buckets(log, 'day', start, cut), start) }
  }
  const columns = []
  if (unit) {
    columns.push(column(step(unit, from, -1), from))
    // the middle of the period finds the same week a year back, where its first day
    // would land a week early
    if (unit !== 'year') {
      const back = startOf(unit, step('year', (from + to) / 2, -1))
      columns.push(column(back, step(unit, back, 1)))
    }
  } else {
    columns.push(column(step('day', from, -daysBetween(from, to)), from))
    const [start, end] = [step('year', from, -1), step('year', to, -1)]
    if (start < end) columns.push(column(start, end))
  }
  const kept = columns.filter(Boolean)
  return kept.length ? { columns: kept, daysSoFar: running ? days + 1 : null } : null
}

export function change(now, then) {
  if (now == null || !(then > 0)) return '–'
  const percent = Math.round((now / then - 1) * 100)
  return `${percent > 0 ? '+' : ''}${f.number(percent || 0)} %`
}

// places

function byPlace(list, name, add) {
  const places = new Map()
  for (const item of list) {
    const key = name(item) ?? 'Unknown location'
    if (!places.has(key)) places.set(key, { name: key, count: 0, km: 0, energy: 0, cost: 0 })
    const place = places.get(key)
    place.count++
    add(place, item)
  }
  return [...places.values()]
}

const top = (list, key, count) => list.filter(p => p[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, count)

export function destinations(drives) {
  const places = byPlace(drives, d => d.end_address, (place, d) => { place.km += driven(d) })
  return {
    visited: [...places].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1)).slice(0, 10),
    furthest: top(places, 'km', 5),
  }
}

export function chargingPlaces(groups) {
  const places = byPlace(groups, g => g.address, (place, g) => { place.energy += g.added ?? 0; place.cost += g.cost ?? 0 })
  return { energy: top(places, 'energy', 5), cost: top(places, 'cost', 5) }
}

export const isWeekend = at => [0, 6].includes(new Date(at).getDay())

// weekday, monday first, against the hour
export function heat(list, amount) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0))
  for (const item of list) {
    const at = new Date(item.start_date)
    grid[(at.getDay() + 6) % 7][at.getHours()] += amount(item) ?? 0
  }
  return grid
}

// charging

const paid = c => c.cost > 0 ? c.cost : 0

export function chargingSums(charges, groups, drives) {
  const kinds = [charges.filter(c => !partIsDC(c)), charges.filter(partIsDC)]
  const cost = sum(charges.map(paid)), km = sum(drives.map(driven))
  // only what was paid for is priced, and paid for is what the charger delivered, so
  // the larger of the two energies, the way TeslaMate's dashboard has it
  const perKwh = list => {
    const priced = list.filter(paid)
    const energy = sum(priced.map(c => Math.max(c.charge_energy_added ?? 0, c.charge_energy_used ?? 0)))
    return energy > 0 ? sum(priced.map(paid)) / energy : null
  }
  return {
    cost,
    unpriced: groups.filter(g => !g.cost).length,
    // every charge over every drive: one without a cost counts as free, since the
    // distance it paid for cannot be told apart from the rest
    per100: km > 0 && cost > 0 ? cost / km * 100 : null,
    // AC first, then DC
    costs: kinds.map(list => sum(list.map(paid))),
    perKwh: kinds.map(perKwh),
    energy: kinds.map(list => sum(list.map(c => c.charge_energy_added ?? 0))),
    minutes: kinds.map(list => sum(list.map(c => c.duration_min ?? 0))),
    counts: [groups.filter(g => !g.isDC).length, groups.filter(g => g.isDC).length],
  }
}

// consumption by temperature and by speed. a band is weighed by distance, total energy
// over total distance, so a short errand cannot outvote the commute

const bandWidth = { temperature: 2, speed: 10 }
// everything from here up shares the last band, as in jheredianet's Usage Stats
export const topSpeed = 140

export function samples(drives, kind) {
  return drives.map(d => ({
    at: d.start_date,
    km: driven(d),
    wh: driveConsumption(d),
    // the whole drive, stops included
    value: kind === 'speed' ? (d.duration_min > 0 ? driven(d) / (d.duration_min / 60) : null) : d.outside_temp_avg,
  })).filter(s => s.value != null && s.wh != null && s.km >= 1)
}

export function average(list) {
  const km = sum(list.map(s => s.km))
  return km > 0 ? sum(list.map(s => s.wh * s.km)) / km : 0
}

export function bands(list, kind) {
  const width = bandWidth[kind], found = new Map()
  for (const s of list) {
    const from = Math.min(Math.floor(s.value / width) * width, kind === 'speed' ? topSpeed : Infinity)
    if (!found.has(from)) found.set(from, [])
    found.get(from).push(s)
  }
  return [...found].filter(([, inside]) => inside.length >= 3).sort((a, b) => a[0] - b[0]).map(([from, inside]) => ({
    from, to: from + width, count: inside.length, km: sum(inside.map(s => s.km)), wh: average(inside),
  }))
}

// a fifth of the distance, not of the number of drives, the same weighing as the bands
export function fifth(list, coldest) {
  if (list.length < 10) return null
  const goal = sum(list.map(s => s.km)) / 5, picked = []
  let km = 0
  for (const s of [...list].sort((a, b) => coldest ? a.value - b.value : b.value - a.value)) {
    picked.push(s)
    km += s.km
    if (km >= goal) break
  }
  const values = picked.map(s => s.value)
  return { wh: average(picked), low: Math.min(...values), high: Math.max(...values) }
}

// records, the ones in the Records table of the same dashboard. path is where a record
// leads: the drive, the charge or the day

const best = (list, score) => list.reduce((lead, x) => {
  const points = score(x)
  return points != null && (!lead || points > lead.points) ? { x, points } : lead
}, null)?.x
const least = (list, score) => best(list, x => score(x) == null ? null : -score(x))

export const drivePath = d => `drive=${d.drive_id}`
export const chargePath = g => `charge=${g.ids}`

export function drivingRecords(drives, dayPath) {
  const done = drives.filter(d => d.end_date != null && driven(d) > 0)
  const list = []
  const add = (title, d, value, tint = '') => d && list.push({
    title, tint, value: value(d), path: drivePath(d),
    detail: [f.date(d.start_date), [d.start_address, d.end_address].filter(Boolean).join(' → ')].filter(Boolean).join(' · '),
  })
  add('Longest drive', best(done, driven), d => f.distance(driven(d), 0))
  add('Longest time behind the wheel', best(done, d => d.duration_min), d => f.duration(d.duration_min))
  const day = best(buckets({ drives: done, groups: [] }, 'day'), b => b.km)
  if (day) {
    list.push({
      title: 'Most distance in one day', tint: '', value: f.distance(day.km, 0), path: dayPath(day.start),
      detail: `${f.date(day.start)} · ${day.drives === 1 ? '1 drive' : `${day.drives} drives`}`,
    })
  }
  add('Top speed', best(done, d => d.speed_max), d => f.speed(d.speed_max))
  add('Highest power', best(done, d => d.power_max), d => f.kw(d.power_max))
  add('Strongest regen', least(done.filter(d => d.power_min < 0), d => d.power_min), d => f.kw(-d.power_min), 'green')
  const efficient = (from, to) => least(done.filter(d => driven(d) >= from && driven(d) < to && driveConsumption(d) > 0), driveConsumption)
  add('Most efficient drive', efficient(10, 50), d => f.consumption(driveConsumption(d)))
  add('Most efficient long drive', efficient(50, Infinity), d => f.consumption(driveConsumption(d)))
  const weather = done.filter(d => driven(d) >= 5)
  add('Coldest drive', least(weather, d => d.outside_temp_avg), d => f.temp(d.outside_temp_avg), 'cyan')
  add('Hottest drive', best(weather, d => d.outside_temp_avg), d => f.temp(d.outside_temp_avg), 'orange')
  return list
}

// the charge list carries no power, so the peaks come on the side, charge by charge
export function chargingRecords(groups, peaks) {
  const done = groups.filter(g => g.end != null)
  const list = []
  const add = (title, g, value) => g && list.push({
    title, tint: '', value: value(g), path: chargePath(g),
    detail: [f.date(g.start), g.address].filter(Boolean).join(' · '),
  })
  const peak = g => g.ids.reduce((top, id) => peaks?.has(id) ? Math.max(top ?? 0, peaks.get(id)) : top, null)
  // a cost on one part of a plug-in is the receipt for the whole of it
  const energy = g => Math.max(g.added ?? 0, g.used ?? 0)
  const price = g => g.cost != null && energy(g) >= 5 ? g.cost / energy(g) : null
  add('Fastest charge', best(done, peak), g => f.kw(peak(g)))
  add('Most energy in one charge', best(done, g => g.added), g => f.kwh(g.added))
  add('Most expensive charge', best(done, g => g.cost), g => f.cost(g.cost))
  add('Cheapest charge per kWh', least(done, price), g => `${f.cost(price(g), 2)}/kWh`)
  add('Lowest level at plug-in', least(done, g => g.battery.start_battery_level), g => `${g.battery.start_battery_level} %`)
  return list
}
