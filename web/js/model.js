import { duration, kw } from './format.js'

const minute = 6e4
export const sum = values => values.reduce((a, b) => a + b, 0)
const known = values => values.filter(v => v != null)
const total = values => known(values).length ? sum(known(values)) : null
const pairs = list => list.slice(1).map((next, i) => [list[i], next])

// drives

export const driven = d => d.odometer_details?.odometer_distance ?? 0

// short rolls are dominated by idle losses, the measure is noise under a kilometre
export function driveEfficiency(d) {
  const diff = d.range_rated?.range_diff
  return diff > 0 && driven(d) >= 1 ? driven(d) / diff * 100 : null
}

// teslamateapi gates consumption_net on a hidden battery buffer but leaves the energy ungated
export function driveConsumption(d) {
  if (d.consumption_net != null) return d.consumption_net
  return d.energy_consumed_net != null && driven(d) >= 1 ? d.energy_consumed_net / driven(d) * 1000 : null
}

export function regen(d) {
  const points = d.drive_details ?? []
  if (!points.length) return null
  const braking = points.filter(p => p.date != null && p.power < 0).sort((a, b) => a.date - b.date)
  let energy = 0
  for (const [before, p] of pairs(braking)) {
    const seconds = (p.date - before.date) / 1000
    // a gap means regen stopped in between, not that it carried on
    if (seconds > 0 && seconds < 1.5) energy -= p.power * seconds / 3600
  }
  return energy
}

export const driveHeated = d => (d.drive_details ?? []).some(p => p.battery_info?.battery_heater)

// charges. a car left plugged in does not charge once: the level dips, charging
// resumes, and TeslaMate records a process for every top-up. they are joined here

const heaterRunning = p => p.battery_info?.battery_heater || p.battery_info?.battery_heater_on
const chargerPower = p => p.charger_details?.charger_power

export function partIsDC(c) {
  if (c.charge_details) return c.charge_details.some(p => p.fast_charger_info?.fast_charger_present)
  // the list carries no power, but an average above 20 kW can only be DC
  return (c.charge_energy_used ?? c.charge_energy_added ?? 0) / (c.duration_min / 60 || Infinity) > 20
}

function partHeaterMinutes(c) {
  const heated = (c.charge_details ?? []).filter(p => p.date != null && heaterRunning(p)).map(p => p.date).sort((a, b) => a - b)
  const gaps = pairs(heated).map(([a, b]) => b - a).filter(gap => gap > 0 && gap < 2 * minute)
  return gaps.length ? sum(gaps) / minute : null
}

export function chargeGroup(parts) {
  const first = parts[0], last = parts.at(-1)
  const added = total(parts.map(c => c.charge_energy_added))
  const used = total(parts.map(c => c.charge_energy_used))
  // active charging only, the gaps in between are standby
  const minutes = total(parts.map(c => c.duration_min))
  const temps = parts.filter(c => c.outside_temp_avg != null)
  const weight = sum(temps.map(c => c.duration_min ?? 1))
  const powers = parts.flatMap(c => known((c.charge_details ?? []).map(chargerPower)))
  return {
    parts, added, used, minutes,
    ids: parts.map(c => c.charge_id),
    start: first.start_date,
    end: last.end_date,
    address: first.address,
    isDC: parts.some(partIsDC),
    battery: {
      start_battery_level: first.battery_details?.start_battery_level,
      end_battery_level: last.battery_details?.end_battery_level,
    },
    efficiency: added > 0 && used > 0 ? added / used : null,
    pluggedMinutes: last.end_date == null ? null : (last.end_date - first.start_date) / minute,
    maxPower: powers.length ? Math.max(...powers) : null,
    avgPower: minutes > 0 && (used ?? added) != null ? (used ?? added) / (minutes / 60) : null,
    outsideTemp: weight > 0 ? sum(temps.map(c => c.outside_temp_avg * (c.duration_min ?? 1))) / weight : null,
    heaterMinutes: total(parts.map(partHeaterMinutes)),
    // teslamateapi writes a missing cost as 0, so 0 means not recorded rather than free
    cost: total(parts.map(c => c.cost > 0 ? c.cost : null)),
    byTessie: parts.some(c => c.byTessie),
  }
}

// what TeslaMate has no cost for, by when it started: receipts are [time, cost]. each goes
// to one charge only, since an interrupted session can be two of them in TeslaMate
export function matchCosts(charges, receipts) {
  const pool = [...receipts], costs = new Map()
  for (const c of charges) {
    if (c.cost > 0 || !pool.length) continue
    const off = pool.map(([at]) => Math.abs(at - c.start_date))
    const nearest = off.indexOf(Math.min(...off))
    if (off[nearest] < 10 * minute) costs.set(c.charge_id, pool.splice(nearest, 1)[0][1])
  }
  return costs
}

export const priced = (charges, costs) => charges.map(c =>
  !(c.cost > 0) && costs?.get(c.charge_id) ? { ...c, cost: costs.get(c.charge_id), byTessie: true } : c)

// same place, no drive in between and a level that held still. an unplugged car
// drifts and a plugged one does not; a charge that began with the cable already in
// joins the one before whatever the level did
export function stitch(charges, drives, stillPlugged) {
  const starts = drives.map(d => d.start_date)
  const joins = (before, next) => {
    if (before.end_date == null || !before.address || before.address !== next.address) return false
    if (!stillPlugged.has(next.charge_id)) {
      const from = before.battery_details?.end_battery_level, to = next.battery_details?.start_battery_level
      if (from == null || to == null || from - to > 1) return false
    }
    return !starts.some(at => at >= before.end_date && at <= next.start_date)
  }
  const groups = []
  for (const charge of [...charges].sort((a, b) => a.start_date - b.start_date)) {
    const open = groups.at(-1)
    if (open && joins(open.at(-1), charge)) open.push(charge)
    else groups.push([charge])
  }
  return groups.map(chargeGroup)
}

// timeline entries. a missing reading becomes NaN, which fails every comparison below
// instead of passing for a zero

const reading = value => value ?? NaN

export const driveEntry = d => ({
  kind: 'drive', drive: d, start: d.start_date, end: d.end_date, route: `drive/${d.drive_id}`,
  from: d.start_address, to: d.end_address,
  startLevel: reading(d.battery_details?.start_battery_level), endLevel: reading(d.battery_details?.end_battery_level),
  startRange: reading(d.range_rated?.start_range), endRange: reading(d.range_rated?.end_range),
  startOdometer: reading(d.odometer_details?.odometer_start), endOdometer: reading(d.odometer_details?.odometer_end),
  // a cold pack reports less usable range without any energy having left the battery
  startsCold: d.battery_details?.start_battery_level > reading(d.battery_details?.start_usable_battery_level),
})

export const chargeEntry = (group, coldCharges) => ({
  kind: 'charge', group, start: group.start, end: group.end, route: `charge/${group.ids}`,
  from: group.address, to: group.address,
  startLevel: reading(group.battery.start_battery_level), endLevel: reading(group.battery.end_battery_level),
  startRange: reading(group.parts[0].range_rated?.start_range), endRange: reading(group.parts.at(-1).range_rated?.end_range),
  startOdometer: reading(group.parts[0].odometer), endOdometer: reading(group.parts.at(-1).odometer),
  // whether the pack was cold is only known through Grafana: no answer, no figures
  startsCold: !coldCharges || coldCharges.has(group.ids[0]),
})

const parkThreshold = 30 * minute
const shortStopMinimum = 5 * minute
const shortStopFloorKWh = 0.05
const missingKm = 0.5

// what the battery lost while the car stood. a cold pack fakes a loss, a moved car
// means an unrecorded drive ate the range, and a gain means a charge slipped past the log
function standingLoss(before, after, efficiency) {
  const lost = before.endRange - after.startRange
  const moved = after.startOdometer - before.endOdometer
  return efficiency != null && lost >= 0 && moved < 1 && !after.startsCold ? lost * efficiency : null
}

// the stretch between two entries: parked, or a drive nobody logged if the odometer moved
function gap(before, after, efficiency) {
  if (before.end == null) return null
  const span = { start: before.end, end: after.start, minutes: (after.start - before.end) / minute }
  const km = after.startOdometer - before.endOdometer
  if (km > missingKm && before.to !== after.from) return { kind: 'missing', ...span, from: before.to, to: after.from, km }
  const kWh = standingLoss(before, after, efficiency)
  const stood = after.start - before.end
  // a short stop earns its row by what it cost, not by how long it took
  if (stood < parkThreshold && !(stood >= shortStopMinimum && kWh >= shortStopFloorKWh)) return null
  const drop = before.endLevel - after.startLevel
  return { kind: 'park', ...span, place: before.to, drop: drop > 0 ? drop : null, kWh }
}

export function withGaps(entries, efficiency) {
  const events = [...entries].sort((a, b) => a.start - b.start)
  return [...events, ...pairs(events).map(([a, b]) => gap(a, b, efficiency)).filter(Boolean)]
}

// a gap belongs to the day it ends, which puts it right under the drive it came before
export function byDay(entries, startOfDay) {
  const days = new Map()
  for (const entry of entries) {
    const key = startOfDay(entry.kind === 'park' || entry.kind === 'missing' ? entry.end : entry.start)
    if (!days.has(key)) days.set(key, [])
    days.get(key).push(entry)
  }
  return [...days].sort((a, b) => b[0] - a[0]).map(([date, list]) => {
    const drives = list.filter(e => e.kind === 'drive'), charges = list.filter(e => e.kind === 'charge')
    return {
      date,
      entries: list.sort((a, b) => b.start - a.start),
      km: drives.length ? sum(drives.map(e => driven(e.drive))) : null,
      kWh: charges.length ? sum(charges.map(e => e.group.added ?? 0)) : null,
    }
  })
}

export function chargeTotals(groups) {
  const energy = sum(groups.map(g => g.added ?? 0))
  const dc = energy > 0 ? Math.round(sum(groups.filter(g => g.isDC).map(g => g.added ?? 0)) / energy * 100) : 0
  const parts = sum(groups.map(g => g.parts.length))
  return {
    energy, dc, ac: 100 - dc,
    cost: sum(groups.map(g => g.cost ?? 0)),
    count: parts > groups.length ? `${groups.length} (${parts})` : `${groups.length}`,
  }
}

// series for the charts. several samples can share a second, and long drives hold
// more points than a screen has pixels

const thin = list => {
  const step = Math.floor(list.length / 1600) + 1
  return step === 1 ? list : list.filter((_, i) => i % step === 0)
}

export function speedSeries(points) {
  const at = new Map()
  for (const p of points) if (p.date != null && p.speed != null) at.set(p.date, Math.max(at.get(p.date) ?? 0, p.speed))
  return thin([...at].sort((a, b) => a[0] - b[0]).map(([x, y]) => ({ x, y })))
}

// GPS altitude is noisy enough to dip below the sea along the coast, so every point
// becomes the mean of its neighbours within fifteen seconds
export function elevationSeries(points) {
  const at = new Map()
  for (const p of points) if (p.date != null && p.elevation != null && !at.has(p.date)) at.set(p.date, p.elevation)
  const samples = [...at].sort((a, b) => a[0] - b[0])
  if (samples.length < 3) return []
  let lo = 0, hi = 0, window = 0
  return thin(samples.map(([x]) => {
    while (hi < samples.length && samples[hi][0] - x <= 15e3) window += samples[hi++][1]
    while (x - samples[lo][0] > 15e3) window -= samples[lo++][1]
    return { x, y: window / (hi - lo) }
  }))
}

export function climb(series) {
  const steps = pairs(series).map(([a, b]) => b.y - a.y)
  return { up: sum(steps.filter(s => s > 0)), down: -sum(steps.filter(s => s < 0)) }
}

// each part picks up where the last one ended, which carries a counter that was
// reset with the cable and lands the stretch on the figure the tiles show
export function chargeSamples(group) {
  let carried = 0
  return group.parts.map(part => {
    const at = new Map()
    for (const p of part.charge_details ?? []) {
      if (p.date == null) continue
      const old = at.get(p.date)
      at.set(p.date, {
        x: p.date,
        power: chargerPower(p) ?? old?.power,
        level: p.battery_level ?? old?.level,
        energy: p.charge_energy_added ?? old?.energy,
      })
    }
    const samples = [...at.values()].sort((a, b) => a.x - b.x)
    const offset = carried - (samples.find(s => s.energy != null)?.energy ?? 0)
    for (const s of samples) if (s.energy != null) carried = s.energy += offset
    return samples
  })
}

// the coldest and the warmest module of the battery, rows of [time, low, high]. the band
// breaks where nothing was heard from the car, and a long stretch is read at wider steps,
// so what counts as silence grows with it. a car that wakes up opens with the temperature
// it fell asleep at, repeated until it sends a new one, and those are left out
export function packTemps(rows, from, to) {
  const silence = Math.max(15 * minute, (to - from) / 50)
  const parts = []
  let last = null, woke = null, part = []
  for (const [x, low, high] of [...rows].sort((a, b) => a[0] - b[0])) {
    if (last != null && x <= last) continue
    if (last == null || x - last > silence) {
      woke = { x, low, high }
      parts.push(part = [])
    }
    last = x
    if (woke) {
      if (low === woke.low && high === woke.high && x - woke.x < 5 * minute) continue
      woke = null
    }
    if (x >= from && x <= to) part.push({ x, y: high, low })
  }
  return parts.filter(p => p.length)
}

// what the log shows about the pace of a charge: on AC the current on offer against
// the current drawn, on DC what the car itself does to hold the power back

const median = values => values.length ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : null

function offer(points) {
  const drawing = points.map(p => p.charger_details).filter(d =>
    d?.charger_power > 0 && d.charger_pilot_current > 0 && d.charger_actual_current > 0 && d.charger_voltage > 0)
  if (!drawing.length) return null
  const pilot = median(drawing.map(d => d.charger_pilot_current))
  const drawn = median(drawing.map(d => d.charger_actual_current))
  const volts = median(drawing.map(d => d.charger_voltage))
  // the reported phase count reads two on three phases for some cars, so it is worked
  // out from what the current and voltage make of the power
  const phases = Math.min(3, Math.max(1, Math.round(
    sum(drawing.map(d => d.charger_power * 1000)) / sum(drawing.map(d => d.charger_actual_current * d.charger_voltage)))))
  return {
    pilot, drawn,
    text: `The charger offered ${pilot} A on ${['one phase', 'two phases', 'three phases'][phases - 1]} and the car drew ${drawn} A`,
    detail: `${drawn} A × ${phases === 1 ? '' : phases + ' × '}${volts} V ≈ ${kw(drawn * phases * volts / 1000)}`,
  }
}

// a warm pack reaches nine tenths of its peak within a minute. two or more with the
// heater running is the car warming the pack as it goes
function heatedClimb(parts) {
  for (const samples of parts) {
    const powered = samples.filter(p => chargerPower(p) > 0)
    if (!powered.length) continue
    const peak = Math.max(...powered.map(chargerPower))
    const top = powered.find(p => chargerPower(p) >= peak * 0.9).date
    const heated = powered.some(p => p.date < top && heaterRunning(p))
    if (top - powered[0].date >= 2 * minute && heated) return { minutes: (top - powered[0].date) / minute, peak }
  }
  return null
}

// power at zero between powered samples is a stop, and so is a gap the level did not
// climb across. a gap it did climb across is the log going quiet, not the charger
function stops(group, parts) {
  let count = group.parts.length - 1
  let stopped = sum(pairs(group.parts).map(([a, b]) => a.end_date == null ? 0 : Math.max(0, b.start_date - a.end_date)))
  for (const samples of parts) {
    const first = samples.findIndex(p => chargerPower(p) > 0)
    const last = samples.findLastIndex(p => chargerPower(p) > 0)
    let since = null
    for (let i = first + 1; first >= 0 && i <= last; i++) {
      const before = samples[i - 1], now = samples[i]
      if (chargerPower(now) === 0) {
        if (since == null) { since = now.date; count++ }
      } else if (since != null) {
        stopped += now.date - since
        since = null
      } else if (now.date - before.date >= 2 * minute && reading(now.battery_level) <= reading(before.battery_level)) {
        stopped += now.date - before.date
        count++
      }
    }
  }
  return { count, minutes: stopped / minute }
}

export function paceFacts(group) {
  const parts = group.parts.map(c => (c.charge_details ?? []).filter(p => p.date != null).sort((a, b) => a.date - b.date))
  if (!parts.some(p => p.length)) return null
  const facts = []
  const current = group.isDC ? null : offer(parts.flat())
  if (current) facts.push({ icon: 'plug', tint: 'green', text: current.text, detail: current.detail })

  const start = parts[0][0]
  if (start?.battery_level > reading(start?.usable_battery_level)) {
    facts.push({
      icon: 'snowflake', tint: 'cyan', text: 'The battery started cold',
      detail: `${start.usable_battery_level} % usable of ${start.battery_level} %`,
    })
  }

  // a warm pack heats for a minute or two and the line ends there. it earns a line when
  // it ran for half the charge or more, or while the power was held back
  const slow = group.isDC ? heatedClimb(parts) : null
  const heater = group.heaterMinutes
  if (heater >= 5 && group.minutes != null
      && (heater * 2 >= group.minutes || current?.drawn < current?.pilot - 1 || slow)) {
    facts.push({
      icon: 'heat', tint: 'red', text: `The battery heater ran for ${duration(heater)} of ${duration(group.minutes)}`,
      detail: slow && `The power took ${duration(slow.minutes)} to climb to ${kw(slow.peak)}`,
    })
  }
  if (parts.flat().some(p => p.not_enough_power_to_heat)) {
    facts.push({ icon: 'thermometer', tint: 'cyan', text: 'The charger gave too little power to heat the battery' })
  }
  if (group.isDC && group.battery.start_battery_level >= 50) {
    facts.push({
      icon: 'battery', tint: 'green',
      text: `Started at ${group.battery.start_battery_level} %, where the car itself holds the power back`,
    })
  }
  // the parts of an AC stretch are standby top-ups, not stops
  const paused = group.isDC ? stops(group, parts) : { count: 0 }
  if (paused.count) {
    facts.push({
      icon: 'pause', tint: 'orange',
      text: `Charging stopped ${paused.count === 1 ? 'once' : paused.count + ' times'} and started again`,
      detail: `${duration(Math.max(1, Math.round(paused.minutes)))} without charging`,
    })
  }
  if (!facts.length) facts.push({ icon: 'check', tint: 'gray', text: 'Nothing stands out in the log' })
  return facts
}
