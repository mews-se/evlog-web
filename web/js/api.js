import * as example from './example.js'
import { matchCosts } from './model.js'

const config = await fetch('config.json').then(r => r.json()).catch(() => ({}))

// ?demo in the address brings out the example data on a server that has the real thing
export const demo = config.demo || new URLSearchParams(location.search).has('demo')

const refusals = {
  504: "The server can't be reached from here. Connect to its network or your VPN, then try again.",
  401: 'Grafana refused access. Turn on anonymous access with GF_AUTH_ANONYMOUS_ENABLED=true.',
}
refusals[403] = refusals[401]

async function load(url) {
  const response = await fetch(url).catch(() => { throw new Error(refusals[504]) })
  if (!response.ok) throw new Error(refusals[response.status] ?? `The server returned an error (HTTP ${response.status}).`)
  return response.text()
}

const isDate = key => key === 'date' || key === 'state_since' || key.endsWith('_date')
const parse = (text, date) => JSON.parse(text, (key, value) => typeof value === 'string' && isDate(key) ? date(value) : value).data

// the example data: three weeks of a made-up Model 3 in Fremont, in teslamateapi's own
// shapes. the clock times are written as UTC and meant to be read as local ones, so the
// morning commute stays in the morning wherever this runs
function shifted(text) {
  const now = new Date(), t = new Date(text)
  const days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 7, 28)) / 864e5)
  return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + days,
    t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()).getTime()
}

const get = async path => demo
  ? parse(await load(`demo/demo-${path.replace(/^\/1\//, '').split('?')[0].replace('/', '-') || 'cars'}.json`), shifted)
  : parse(await load(`api/v1/cars${path}`), Date.parse)

export const cars = async () => (await get('')).cars

// one car for now, the first there is
let first = null
const car = () => demo ? 1 : (first ??= cars().then(list => list[0].car_id).catch(error => { first = null; throw error }))

export const status = async () => (await get(`/${await car()}/status`)).status
export const updates = async () => (await get(`/${await car()}/updates`)).updates ?? []
export const drive = async id => (await get(`/${await car()}/drives/${id}`)).drive
export const charge = async id => (await get(`/${await car()}/charges/${id}`)).charge
export async function thisCar() {
  const id = await car()
  return (await cars()).find(c => c.car_id === id)
}
export const efficiency = async () => (await thisCar())?.car_details?.efficiency

// newest first, and null rather than an empty list when nothing matched. older servers
// ignore startDate, so the bound is applied here too. a broken page is skipped, three in
// a row is a server that has stopped answering
async function pages(kind, since) {
  const size = 500, bound = since == null ? '' : `&startDate=${encodeURIComponent(new Date(since).toISOString())}`
  const all = []
  let failures = 0
  for (let page = 1; page <= 40; page++) {
    try {
      const batch = (await get(`/${await car()}/${kind}?show=${size}&page=${page}${bound}`))[kind] ?? []
      all.push(...batch)
      failures = 0
      if (batch.length < size || batch.at(-1).start_date < since) break
    } catch (error) {
      if (++failures === 3 || error.message === refusals[504]) {
        if (!all.length) throw error
        break
      }
    }
  }
  return since == null ? all : all.filter(x => x.start_date >= since)
}

export const drives = since => pages('drives', since)
// plug-ins that never delivered anything have nothing to show and inflate the count
export const charges = async since => (await pages('charges', since)).filter(c => c.charge_energy_added > 0)

// what teslamateapi does not carry comes from Grafana, one array per column
const ask = (name, sample, read, params = () => ({})) => async (...args) => {
  if (demo) return typeof sample === 'function' ? sample(...args) : sample
  if (!config.grafana) throw new Error('This page is read through Grafana, and the server has no address to it.')
  return read(JSON.parse(await load(`extra/${name}?${new URLSearchParams({ car: await car(), ...params(...args) })}`)))
}
// most of it is extra: the page stands without the answer, so a failure is only a missing figure
const extra = (...what) => {
  const get = ask(...what)
  return (...args) => get(...args).catch(() => null)
}
// columns of numbers turned into one object per row
const rows = make => columns => (columns[0] ?? []).map((_, i) => make(...columns.map(c => c[i] == null ? null : Number(c[i]))))
const single = columns => columns[0]?.[0] || null
const ids = columns => new Set((columns[0] ?? []).map(Number))

export const marketingName = extra('marketing-name', 'LR AWD', single)
export const heaterNow = extra('heater-now', true, columns => single(columns) === 'true')
export const countries = extra('countries', () => [{ code: 'us', drives: 33, km: 947, last: Date.now() }],
  ([codes = [], drives, km, last]) => codes.map((code, i) => ({ code, drives: Number(drives[i]), km: Number(km[i]), last: last[i] * 1000 })))
// which countries every drive and charge has to do with
export const borders = extra('borders', () => ({
  drive: new Map(Array.from({ length: 33 }, (_, i) => [i + 1, ['us']])), charge: new Map(Array.from({ length: 6 }, (_, i) => [i + 1, ['us']])),
}), ([kinds = [], list, from, to]) => {
  const found = { drive: new Map(), charge: new Map() }
  kinds.forEach((kind, i) => found[kind].set(Number(list[i]), [from[i], to[i]]))
  return found
})
export const health = ask('range', example.health, columns => {
  const [found] = rows((whenNew, now, perKm) => ({ whenNew, now, perKm }))(columns)
  return found?.perKm ? found : null
})
export const capacity = extra('capacity', example.capacity, rows((km, range) => ({ km, range })))
export const levels = extra('levels', example.levels, rows((level, seconds) => ({ level, seconds })))
// the days are UTC days, and each goes on the same date here
export const tyres = ask('tyres', example.tyres, rows((at, ...bar) => {
  const day = new Date(at * 1000)
  return { day: new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()).getTime(), bar }
}))
export const detour = extra('detour', 1.3, columns => Number(single(columns)) || null)
export const tracks = ask('tracks', async () => {
  const points = JSON.parse(await load('demo/demo-positions.json'))
  return [points.map(p => shifted(p.date) / 1000), points.map(p => p.lat), points.map(p => p.lon)]
}, columns => columns, (from, to) => ({ from, to }))
export const heaterDrives = extra('heater-drives', new Set([1, 24]), ids)
export const heaterCharges = extra('heater-charges', new Set([2]), ids)
export const coldCharges = extra('cold-charges', new Set([2]), ids)
export const stillPlugged = extra('still-plugged', new Set([6]), ids)
export const chargePeaks = extra('charge-peaks', new Map([[1, 11], [2, 153], [3, 11], [4, 11], [5, 11], [6, 11]]),
  ([list = [], kw = []]) => new Map(list.flatMap((id, i) => kw[i] == null ? [] : [[Number(id), Number(kw[i])]])))
export const climateMinutes = extra('climate',
  (from, to) => to - from < 36e5 ? Math.round((to - from) / 6e4 * 0.8) : null,
  columns => Number(single(columns)), (from, to) => ({ from, to }))

// [name, latitude, longitude] of every open Supercharger in the world
export const superchargers = async () => JSON.parse(await load('superchargers'))

// Tessie knows some of what TeslaMate does not. the server has the key to it, and
// everything here is extra
export const withTessie = !demo && config.tessie === true
const tessie = async (name, params = {}) => {
  if (!withTessie) return null
  try {
    return JSON.parse(await load(`tessie/${name}?${new URLSearchParams({ car: await car(), ...params })}`))
  } catch {
    return null
  }
}
export const configuration = () => tessie('car')
export async function batteryTemps(from, to) {
  if (demo) return example.temps(from ?? Date.now() - 18e5, to ?? Date.now())
  return await tessie('temps', from == null ? {} : { from: from - 9e5, to }) ?? []
}

// the costs of the charges TeslaMate has none for. a list is matched as a whole, and a
// charge on its own keeps what the list gave it
export const knownCosts = new Map()
export async function tessieCosts(charges, alone) {
  const without = charges.filter(c => !(c.cost > 0))
  if (without.length && !(alone && without.every(c => knownCosts.has(c.charge_id)))) {
    const receipts = await tessie('charges', { from: Math.min(...charges.map(c => c.start_date)) - 36e5 })
    const found = receipts && matchCosts(charges, receipts)
    if (found) for (const c of without) knownCosts.set(c.charge_id, found.get(c.charge_id))
  }
  return knownCosts
}

// where the server's own pages are, for the links to them
const address = url => !demo && /^https?:\/\//.test(url) ? url : null
export const teslamate = address(config.teslamate), grafana = address(config.grafana)
// where a charge's cost is typed in; TeslaMate keeps it per charge
export const costPage = id => teslamate && `${teslamate}/charge-cost/${id}`
