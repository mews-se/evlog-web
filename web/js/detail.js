import { html } from './html.js'
import { icon } from './icons.js'
import { tile, linkTile, splitTile, efficiencyTint, failure } from './parts.js'
import { lineChart } from './chart.js'
import { tileMap } from './map.js'
import * as api from './api.js'
import * as f from './format.js'
import * as m from './model.js'

const hint = matchMedia('(hover: hover)').matches ? 'Point at the chart' : 'Drag the chart'
const placed = p => p.latitude != null && p.longitude != null

const near = (list, at, key = 'x') => list.reduce((best, p) => Math.abs(p[key] - at) < Math.abs(best[key] - at) ? p : best)

function drivePage(drive) {
  const points = drive.drive_details ?? []
  const track = points.filter(placed)
  const readable = track.filter(p => p.date != null)
  const speeds = m.speedSeries(points), heights = m.elevationSeries(points)
  const efficiency = m.driveEfficiency(drive), tint = efficiencyTint(efficiency)
  const speedHint = `${hint} to follow the drive`

  const { up, down } = m.climb(heights)
  const net = Math.round(up - down)
  const climbed = `↑ ${f.altitude(up)}  ↓ ${f.altitude(down)}  Δ ${net > 0 ? '+' : net < 0 ? '−' : '±'}${f.altitude(Math.abs(net))}`

  const markup = html`
    ${track.length > 1 && html`<div class="map" role="region" aria-label="Map of the drive"></div>`}
    ${speeds.length > 2 && html`<div class="card chart"><p><b>Speed</b><span id="speed" class="num third">${speedHint}</span></p><div class="plot blue"></div></div>`}
    ${heights.length > 2 && html`<div class="card chart"><p><b>Elevation</b><span id="height" class="num second">${climbed}</span></p><div class="plot brown"></div></div>`}
    <div class="tiles">
      ${tile('route', 'blue', 'Distance', f.distance(m.driven(drive)))}
      ${tile('clock', 'gray', 'Duration', f.duration(drive.duration_min))}
      ${splitTile(['bolt', 'orange', 'Energy (net)', f.energy(drive.energy_consumed_net)], ['regen', 'green', 'Regen', f.energy(m.regen(drive))])}
      ${tile('carBolt', 'purple', 'Consumption', f.consumption(m.driveConsumption(drive)))}
      ${tile('leaf', tint, 'Efficiency', f.pct(efficiency, 0), tint)}
      ${tile('gaugeHigh', 'orange', 'Max / avg', `${f.number(drive.speed_max ?? 0)} / ${f.speed(drive.speed_avg ?? 0)}`)}
      ${tile('battery', 'green', 'Battery', f.battery(drive.battery_details) ?? '–')}
      ${tile('thermometer', 'teal', 'Outside temp', f.temp(drive.outside_temp_avg))}
      ${m.driveHeated(drive) && tile('heat', 'red', 'Battery heater', 'On during the drive', 'red')}
    </div>`

  function start(sheet) {
    const live = []
    const place = p => ({ lat: p.latitude, lon: p.longitude })
    const map = track.length > 1 && tileMap(sheet.querySelector('.map'), {
      tracks: [track.map(p => [p.latitude, p.longitude])],
      posts: [{ ...place(track[0]), tint: 'green', icon: icon('flag'), label: 'Start' },
        { ...place(track.at(-1)), tint: 'red', icon: icon('checkers'), label: 'Finish' }],
    })
    const charts = []
    const read = at => {
      charts.forEach(c => c.mark(at))
      const p = at != null && readable.length ? near(readable, at, 'date') : null
      if (map) map.spot(p && [p.latitude, p.longitude])
      const speed = sheet.querySelector('#speed'), height = sheet.querySelector('#height')
      if (speed) {
        speed.className = `num ${p ? 'blue' : 'third'}`
        speed.textContent = p ? [f.time(p.date), p.speed != null && f.speed(p.speed), p.power != null && `${Math.trunc(p.power)} kW`,
          p.battery_level != null && `${p.battery_level} %`].filter(Boolean).join(' · ') : speedHint
      }
      if (height) {
        height.className = `num ${at == null ? 'second' : 'brown'}`
        height.textContent = at == null ? climbed : f.altitude(near(heights, at).y)
      }
    }
    const [first, second] = sheet.querySelectorAll('.plot')
    if (speeds.length > 2) {
      charts.push(lineChart(first, { lines: [{ points: speeds, tint: 'blue', area: true }], height: 160, label: 'Speed over time', onRead: read }))
    }
    if (heights.length > 2) {
      // the axis follows the terrain, not the sea
      const ys = heights.map(p => p.y), low = Math.min(...ys), high = Math.max(...ys), pad = Math.max(5, (high - low) * 0.15)
      charts.push(lineChart(second ?? first, {
        lines: [{ points: heights, tint: 'brown', area: true }], height: 120, range: [low - pad, high + pad], label: 'Elevation over time', onRead: read,
      }))
    }
    live.push(...charts, ...(map ? [map] : []))
    return live
  }
  return { title: f.day(drive.start_date), markup, start }
}

function costTile(group) {
  const title = group.byTessie ? 'Cost (Tessie)' : 'Cost'
  const page = group.parts.length === 1 && api.costPage(group.ids[0])
  return page ? linkTile(page, 'banknote', 'blue', title, f.cost(group.cost)) : tile('banknote', 'blue', title, f.cost(group.cost))
}

function chargePage(group, climate) {
  const tint = group.isDC ? 'red' : 'green'
  const located = group.parts.find(placed)
  const parts = m.chargeSamples(group), samples = parts.flat()
  const facts = m.paceFacts(group)
  const curveHint = `${hint} to read the charge`

  const markup = html`
    ${located && html`<div class="map near" role="region" aria-label="Map of the charging location"></div>`}
    <div class="tiles">
      ${tile('bolt', tint, 'Added', f.kwh(group.added))}
      ${tile('boltClock', 'orange', 'Used', f.kwh(group.used))}
      ${tile('cycle', 'mint', 'Efficiency', f.ratio(group.efficiency))}
      ${tile('gaugeFull', tint, 'Max power', f.kw(group.maxPower))}
      ${tile('gauge', tint, 'Avg power', f.kw(group.avgPower))}
      ${tile('battery', 'green', 'Battery', f.battery(group.battery) ?? '–')}
      ${tile('clock', 'gray', 'Charge time', f.duration(group.minutes))}
      ${group.parts.length > 1 && tile('plug', 'gray', 'Plugged in', f.duration(group.pluggedMinutes))}
      <div class="bare" id="cost">${costTile(group)}</div>
      ${tile('thermometer', 'teal', 'Outside temp', f.temp(group.outsideTemp))}
      ${group.heaterMinutes != null && tile('heat', 'red', 'Battery heater', f.duration(group.heaterMinutes))}
      ${climate > 0 && tile('fan', 'cyan', 'Climate', `~${f.duration(climate)}`)}
    </div>
    ${facts && html`<div class="card facts"><b>What set the pace</b>${facts.map(fact =>
      html`<div>${icon(fact.icon, fact.tint)}<p>${fact.text}${fact.detail && html`<small class="num">${fact.detail}</small>`}</p></div>`)}</div>`}
    ${samples.length > 2 && html`<div class="card chart"><p><b>Charge curve</b><span id="reading" class="num third">${curveHint}</span></p>
      <div class="plot"></div>
      <p class="legend"><span class="${tint}"><i></i>Power (kW)</span><span class="blue"><i class="dashed"></i>Battery (%)</span></p></div>`}
    <div class="bare" id="warmth"></div>`

  function start(sheet) {
    const live = []
    if (located) {
      live.push(tileMap(sheet.querySelector('.map'), {
        zoom: 15, posts: [{ lat: located.latitude, lon: located.longitude, tint, icon: icon('bolt'), label: group.address ?? '' }],
      }))
    }
    if (samples.length > 2) {
      // one line per part, so the curve breaks where a joined stretch stood still
      const line = key => parts.map(p => p.filter(s => s[key] != null).map(s => ({ x: s.x, y: s[key] }))).filter(p => p.length)
      const reading = sheet.querySelector('#reading')
      let warmth = null
      // both charts are read at the same moment, whichever is pointed at
      const read = at => {
        const s = at == null ? null : near(samples, at)
        curve.mark(s?.x)
        warmth?.mark(s?.x)
        reading.className = `num ${s ? 'second' : 'third'}`
        reading.innerHTML = s ? html`${f.time(s.x)}${s.power != null && html` · <span class="${tint}">${Math.trunc(s.power)} kW</span>`}${
          s.level != null && html` · <span class="blue">${s.level} %</span>`}${s.energy != null && html` · ${f.kwh(s.energy)}`}` : curveHint
      }
      const curve = lineChart(sheet.querySelector('.plot'), {
        lines: [...line('power').map(points => ({ points, tint })), ...line('level').map(points => ({ points, tint: 'blue', dashed: true }))],
        height: 180, label: 'Charging power and battery level over time', onRead: read,
      })
      live.push(curve)
      const span = [samples[0].x, samples.at(-1).x]
      if (span[0] < span[1]) api.batteryTemps(...span).then(rows => {
        if (!sheet.isConnected) return
        warmth = tempChart(sheet.querySelector('#warmth'), m.packTemps(rows, ...span), span, read)
        if (warmth) live.push(warmth)
      })
    }
    // Tessie comes when it comes, and the page does not wait for it
    if (group.parts.some(c => !(c.cost > 0))) api.tessieCosts(group.parts, true).then(costs => {
      const paid = m.chargeGroup(m.priced(group.parts, costs))
      if (paid.cost !== group.cost && sheet.isConnected) sheet.querySelector('#cost').innerHTML = costTile(paid)
    })
    return live
  }
  return { title: group.address ?? 'Charge', markup, start }
}

// the battery's temperature under the charge curve, read at the same moment. a chart of
// its own, degrees have no business on an axis that counts kilowatts and percent
function tempChart(element, parts, span, onRead) {
  const list = parts.flat()
  if (list.length < 3) return null
  const text = p => f.tempSpan(p.low, p.y), ends = `${text(list[0])} → ${text(list.at(-1))}`
  element.innerHTML = html`<div class="card chart"><p><b>Battery temperature</b><span class="num second">${ends}</span></p>
    <div class="plot"></div><p class="note">From the coldest to the warmest module, via Tessie.</p></div>`
  const reading = element.querySelector('.num')
  // room above and below, or half a degree of drift overnight fills the whole height
  const low = Math.min(...list.map(p => p.low)) - 3, high = Math.max(...list.map(p => p.y)) + 3
  const chart = lineChart(element.querySelector('.plot'), {
    lines: parts.map(points => ({ points, tint: 'orange' })), span, range: [low, high], height: 110,
    format: x => `${f.number(x)}°`, label: 'Battery temperature over time', onRead,
  })
  return {
    ...chart,
    mark(at) {
      chart.mark(at)
      const p = at == null ? null : near(list, at)
      reading.innerHTML = p ? html`${f.time(p.x)} · <span class="orange">${text(p)}</span>` : ends
    },
  }
}

export async function entryPage(kind, ids) {
  if (kind === 'drive') return drivePage(await api.drive(ids))
  const parts = (await Promise.all(ids.split(',').map(api.charge))).sort((a, b) => a.start_date - b.start_date)
  const group = m.chargeGroup(m.priced(parts, api.knownCosts))
  return chargePage(group, group.end != null && await api.climateMinutes(group.start, group.end))
}

let live = [], shown = {}
const places = new Map()

function steps({ path, order }) {
  if (order.length < 2) return ''
  const at = order.indexOf(path)
  const step = (to, name, label) => html`<a class="disc" ${to ? html`href="#/${to}"` : html`aria-disabled="true"`} aria-label="${label}" title="${label}">${icon(name)}</a>`
  return html`${step(order[at - 1], 'up', 'Newer')}${step(at < 0 ? null : order[at + 1], 'down', 'Older')}`
}

// a page further in than the list beside it needs its way back on a wide screen too
const frame = (title, sheet, page) => html`<header class="bar"><div class="title"><a class="disc back ${page.deep && 'deep'}" href="#/${page.back}" aria-label="Back">${icon('left')}</a>
    <h1 class="cut">${title}</h1><span class="end">${steps(page)}</span></div></header><div class="sheet">${sheet}</div>`

// page: its path, where back leads, the run of entries it belongs to, how to load it
// and the version of what it is made from. the run arrives on its own, and when that
// is after the page only the way on from here has changed
export async function show(pane, page) {
  const last = shown
  shown = page
  if (page.path === last.path && page.version === last.version) {
    const end = pane.querySelector('.end')
    if (end) end.innerHTML = steps(page)
    return
  }
  if (last.path) places.set(last.path, pane.scrollTop)
  const current = () => shown.path === page.path && shown.version === page.version
  const put = (title, markup, full) => {
    live.forEach(part => part.remove())
    live = []
    pane.toggleAttribute('data-full', full === true)
    pane.innerHTML = frame(title, markup, shown)
  }
  // a quick answer goes straight in, a slow one must not leave the last entry standing
  const slow = setTimeout(() => current() && put('', html`<span class="spin" role="status" aria-label="Loading"></span>`), 250)
  let content
  try {
    content = await page.load()
  } catch (error) {
    content = { title: '', markup: failure(error.message) }
  }
  clearTimeout(slow)
  if (!current()) return
  put(content.title, content.markup, content.full)
  // back out of an entry the list is where it was left
  const kept = last.path === page.path || last.path?.startsWith(`${page.path}/`)
  pane.scrollTop = kept ? places.get(page.path) ?? 0 : 0
  live = content.start?.(pane.querySelector('.sheet')) ?? []
}
