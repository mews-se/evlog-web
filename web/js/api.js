const config = await fetch('config.json').then(r => r.json()).catch(() => ({}))

// ?demo in the address brings out the example data on a server that has the real thing
export const demo = config.demo || new URLSearchParams(location.search).has('demo')

const refusals = {
  504: "The server can't be reached from here. Connect to its network or your VPN, then try again.",
  401: 'Grafana refused access. Turn on anonymous access with GF_AUTH_ANONYMOUS_ENABLED=true.',
}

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
export async function efficiency() {
  const id = await car()
  return (await cars()).find(c => c.car_id === id)?.car_details?.efficiency
}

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

// what teslamateapi does not carry comes from Grafana, one array per column. all of it is
// extra: the page stands without the answers, so a failure is only a missing figure
const extra = (name, example, read, params = {}) => async (...args) => {
  if (demo) return typeof example === 'function' ? example(...args) : example
  try {
    const query = new URLSearchParams({ car: await car(), ...(typeof params === 'function' ? params(...args) : params) })
    return read(JSON.parse(await load(`extra/${name}?${query}`)))
  } catch {
    return null
  }
}
const single = columns => columns[0]?.[0] || null
const ids = columns => new Set((columns[0] ?? []).map(Number))

export const marketingName = extra('marketing-name', 'LR AWD', single)
export const heaterNow = extra('heater-now', true, columns => single(columns) === 'true')
export const country = extra('country', 'us', single)
export const degradation = extra('range', 100 - 479 * 100 / 499, ([whenNew, now]) =>
  whenNew?.[0] > 0 ? Math.max(0, 100 - now[0] * 100 / whenNew[0]) : null)
export const heaterDrives = extra('heater-drives', new Set([1, 24]), ids)
export const heaterCharges = extra('heater-charges', new Set([2]), ids)
export const coldCharges = extra('cold-charges', new Set([2]), ids)
export const stillPlugged = extra('still-plugged', new Set([6]), ids)
export const chargePeaks = extra('charge-peaks', new Map([[1, 11], [2, 153], [3, 11], [4, 11], [5, 11], [6, 11]]),
  ([list = [], kw = []]) => new Map(list.flatMap((id, i) => kw[i] == null ? [] : [[Number(id), Number(kw[i])]])))
export const climateMinutes = extra('climate',
  (from, to) => to - from < 36e5 ? Math.round((to - from) / 6e4 * 0.8) : null,
  columns => Number(single(columns)), (from, to) => ({ from, to }))

// where a charge's cost is typed in; TeslaMate keeps it per charge
export const costPage = id => !demo && /^https?:\/\//.test(config.teslamate) ? `${config.teslamate}/charge-cost/${id}` : null
