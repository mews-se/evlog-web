import { html } from './html.js'
import { icon } from './icons.js'
import { efficiencyTint, failure } from './parts.js'
import { driveBody, chargeBody, chargeSummary } from './rows.js'
import { bandChart } from './chart.js'
import * as api from './api.js'
import * as f from './format.js'
import * as m from './model.js'
import * as t from './tally.js'
import { startOf, step, weekNumber, isoDay, fromIsoDay } from './calendar.js'

const units = { week: 'Week', month: 'Month', year: 'Year', span: 'Custom' }
const links = [
  ['charging', 'boltClock', 'Charging statistics'],
  ['destinations', 'pin', 'Destinations'],
  ['temperature', 'thermometer', 'Temperature and consumption'],
  ['speed', 'gaugeHigh', 'Speed and consumption'],
  ['records', 'trophy', 'Personal records'],
]
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const periodTitle = (unit, at) => {
  if (unit === 'day') return f.day(at)
  if (unit === 'month') return f.month(at)
  if (unit === 'year') return String(new Date(at).getFullYear())
  const { week, year } = weekNumber(at)
  return `Week ${week}, ${year}`
}
// a span ends at midnight after its last day, which is the day the title names
const spanTitle = (from, to) => f.dateSpan(from, step('day', to, -1))

const chevron = icon('right', 'third')
const group = (title, body, { note, reading, wide } = {}) => html`<section class="group ${wide && 'wide'}">
  ${title && html`<h2>${title}${reading && html`<span class="num" data-reading="${reading}"></span>`}</h2>`}
  ${body}${note && html`<p class="note">${note}</p>`}</section>`
const lines = pairs => html`<dl class="card lines">${pairs.filter(Boolean).map(([label, value]) =>
  html`<div><dt>${label}</dt><dd class="num">${value}</dd></div>`)}</dl>`
const list = rows => html`<div class="card rows plain">${rows}</div>`

const place = ({ href, title, detail, value, tint }) => html`<${href ? 'a' : 'div'} class="place" ${href && html`href="${href}"`}>
  <span><b class="cut">${title}</b><small class="cut num">${detail}</small></span><strong class="num ${tint}">${value}</strong>${href && chevron}</${href ? 'a' : 'div'}>`

function split([left, right], labels, tints) {
  const all = left + right
  const share = (value, i) => html`<span class="${tints[i]}">${f.pct(all > 0 ? value / all * 100 : 0, 0)} ${labels[i]}</span>`
  return html`<div class="share"><p>${all > 0 && html`<i class="${tints[0]}" style="flex-grow:${left / all}"></i><i class="${tints[1]}" style="flex-grow:${right / all}"></i>`}</p>
    <p>${share(left, 0)}${share(right, 1)}</p></div>`
}

// the driving first, the charging last. charged kWh beside the distance read as what
// the drives had used
function bucketRow(b, title, href) {
  const efficiency = t.bucketEfficiency(b)
  const charging = b.charges ? [b.charges, f.kwh(b.added), b.cost > 0 && f.cost(b.cost)].filter(Boolean).join(' · ') : '0'
  const body = html`<div><h3>${title}</h3>
      <p class="figures num"><span class="blue">${f.distance(b.km, 0)}</span><span class="purple">${f.kwh(b.used)}</span><span class="${efficiencyTint(efficiency)}">${f.pct(efficiency, 0)}</span></p>
      <p class="counts num"><span title="Drives">${icon('road', '', 'Drives')}${b.drives}</span><span title="Time driven">${icon('clock', '', 'Time driven')}${f.duration(b.minutes)}</span><span title="Charges">${icon('bolt', '', 'Charges')}${charging}</span></p>
    </div>${href && chevron}`
  return href ? html`<a class="bucket" href="${href}">${body}</a>` : html`<div class="bucket">${body}</div>`
}

function heatmap(grid, tint) {
  const peak = Math.max(...grid.flat())
  // an empty square should read as a square, not as a hole
  const shade = value => value > 0 ? 0.15 + 0.85 * value / peak : 0.08
  return html`<div class="card heat ${tint}" role="img" aria-label="Weekday against hour">${grid.map((hours, day) =>
    html`<span>${weekdays[day][0]}</span>${hours.map((value, hour) => html`<i data-cell="${day},${hour}" style="opacity:${shade(value).toFixed(3)}"></i>`)}`)}
    <span></span>${grid[0].map((_, hour) => html`<small>${hour % 6 === 0 && hour}</small>`)}</div>`
}

function readHeat(sheet, grid, format) {
  const reading = sheet.querySelector('[data-reading=heat]')
  const read = e => {
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.dataset.cell
    if (!cell) return void (reading.textContent = '')
    const [day, hour] = cell.split(',').map(Number)
    reading.textContent = `${weekdays[day]} ${String(hour).padStart(2, '0')}–${String(hour + 1).padStart(2, '0')} · ${format(grid[day][hour])}`
  }
  const map = sheet.querySelector('.heat')
  map.addEventListener('pointerdown', read)
  map.addEventListener('pointermove', read)
  map.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') reading.textContent = '' })
}

const waiting = html`<span class="spin" role="status" aria-label="Loading"></span>`
const nothing = (name, text) => html`<div class="empty">${icon(name)}<b>${text}</b></div>`

export class Statistics {
  unit = 'month'
  // the last seven days until something else is picked
  span = [step('day', startOf('day', Date.now()), -6), startOf('day', Date.now())]
  version = 0

  constructor(pane, onChange) {
    this.pane = pane
    this.onChange = onChange
    pane.innerHTML = html`<header class="bar"><div class="title"><h1>Statistics</h1></div></header><div id="shelf"></div>`
    pane.addEventListener('click', e => {
      const unit = e.target.closest('button')?.dataset.unit
      if (!unit) return
      this.unit = unit
      this.render()
      this.onChange()
    })
    pane.addEventListener('change', e => {
      const [from, to] = [...pane.querySelectorAll('input')].map(input => fromIsoDay(input.value))
      if (from == null || to == null) return
      // whichever was moved past the other takes it along
      this.span = from <= to ? [from, to] : e.target.name === 'from' ? [from, from] : [to, to]
      pane.querySelectorAll('input').forEach((input, i) => { input.value = isoDay(this.span[i]) })
      this.renderBuckets()
      if (this.selected?.startsWith('span=')) location.replace(`#/statistics/${this.spanPath}`)
    })
  }

  async load() {
    const run = this.run = Symbol()
    this.loaded = Date.now()
    if (!this.log) this.pane.querySelector('#shelf').innerHTML = waiting
    try {
      // one list failing should not zero the other's columns
      const [drives, charges] = await Promise.allSettled([api.drives(), api.charges()])
      if (run !== this.run) return
      const refused = [drives, charges].find(list => list.status === 'rejected')
      this.partial = refused != null
      if (refused && !drives.value?.length && !charges.value?.length) throw refused.reason
      const build = extras => {
        this.log = {
          drives: drives.value ?? [], charges: charges.value ?? [],
          heaterDrives: extras?.[0], heaterCharges: extras?.[1], stillPlugged: extras?.[2] ?? new Set(), peaks: extras?.[3],
        }
        this.log.groups = m.stitch(this.log.charges, this.log.drives, this.log.stillPlugged)
        this.version++
        this.render()
        this.onChange()
      }
      build(this.extras)
      // these scan the same tables the lists are read from, so they wait their turn
      this.extras = await Promise.all([api.heaterDrives(), api.heaterCharges(), api.stillPlugged(), api.chargePeaks()])
      if (run === this.run) build(this.extras)
    } catch (error) {
      if (run !== this.run) return
      // what is already up is better than nothing, the next round tries again
      if (this.log) return
      this.error = error.message
      this.version++
      this.pane.querySelector('#shelf').innerHTML = failure(error.message)
      this.onChange()
    }
  }

  get spanPath() { return `span=${isoDay(this.span[0])}..${isoDay(this.span[1])}` }

  // what stands beside the list when nothing in it has been chosen
  get first() {
    if (!this.log) return null
    if (this.unit === 'span') return this.spanPath
    const newest = t.buckets(this.log, this.unit)[0]
    return newest ? `${this.unit}=${isoDay(newest.start)}` : null
  }

  render() {
    if (!this.log) return
    const { drives, charges } = this.log
    const today = isoDay(Date.now())
    const field = (name, title, at) => html`<label>${title}<input type="date" name="${name}" value="${isoDay(at)}" max="${today}"></label>`
    // a list without its data has nothing behind its link
    const open = links.filter(([key]) => key === 'charging' ? charges.length : key === 'records' || drives.length)
    this.pane.querySelector('#shelf').innerHTML = drives.length || charges.length ? html`
      ${this.partial && html`<p class="note orange">Some of the data could not be loaded.</p>`}
      <nav class="card rows plain menu" aria-label="Statistics">${open.map(([key, name, title]) =>
        html`<a href="#/statistics/${key}">${icon(name, 'blue')}<span>${title}</span>${chevron}</a>`)}</nav>
      <div class="segment four" role="group" aria-label="Period">${Object.entries(units).map(([key, title]) =>
        html`<button type="button" data-unit="${key}" aria-pressed="${key === this.unit}">${title}</button>`)}</div>
      ${this.unit === 'span' && html`<div class="card lines">${field('from', 'From', this.span[0])}${field('to', 'To', this.span[1])}</div>`}
      <div class="card rows plain" id="buckets"></div>` : nothing('bars', 'No drives yet')
    this.renderBuckets()
  }

  renderBuckets() {
    const rows = this.pane.querySelector('#buckets')
    if (!rows) return
    const [from, to] = [this.span[0], step('day', this.span[1], 1)]
    rows.innerHTML = this.unit === 'span'
      ? bucketRow(t.total(t.buckets(this.log, 'day', from, to), from), spanTitle(from, to), `#/statistics/${this.spanPath}`)
      : html`${t.buckets(this.log, this.unit).map(b => bucketRow(b, periodTitle(this.unit, b.start), `#/statistics/${this.unit}=${isoDay(b.start)}`))}`
    this.mark()
  }

  select(path) {
    if (path === this.selected) return
    this.selected = path
    const [unit, value] = path?.split('/')[0].split('=') ?? []
    // an address that names a week brings out the weeks
    const span = unit === 'span' ? readSpan(value) : null
    if (unit in units && unit !== this.unit || span && `span=${value}` !== this.spanPath) {
      this.unit = unit
      if (span) this.span = span
      this.render()
    } else this.mark()
  }

  mark() {
    this.pane.querySelector('[aria-current]')?.removeAttribute('aria-current')
    const root = this.selected?.split('/')[0]
    if (root) this.pane.querySelector(`a[href="#/statistics/${CSS.escape(root)}"]`)?.setAttribute('aria-current', 'true')
  }

  // the page behind the last step of a path: title, markup, the entries it lists and
  // what to start once it stands
  page(path) {
    if (!this.log) return { title: '', markup: this.error ? failure(this.error) : waiting }
    const last = path.split('/').at(-1), at = last.indexOf('=')
    const kind = at < 0 ? last : last.slice(0, at), value = at < 0 ? null : decodeURIComponent(last.slice(at + 1))
    const page = {
      week: () => this.period(path, 'week', value),
      month: () => this.period(path, 'month', value),
      year: () => this.period(path, 'year', value),
      span: () => this.period(path, null, value),
      day: () => this.day(path, value),
      charging: () => this.charging(path),
      destinations: () => this.destinations(path),
      to: () => this.arrivals(path, value),
      at: () => this.chargesAt(path, value),
      temperature: () => this.consumption('temperature'),
      speed: () => this.consumption('speed'),
      records: () => this.records(path, value),
    }[kind]?.()
    return page ?? { title: 'Statistics', markup: nothing('question', 'There is no such page') }
  }

  period(path, unit, value) {
    const picked = unit ? null : readSpan(value)
    const day = fromIsoDay(value)
    if (!picked && day == null) return null
    const from = picked ? picked[0] : startOf(unit, day)
    const to = picked ? step('day', picked[1], 1) : step(unit, from, 1)
    const title = picked ? spanTitle(from, to) : periodTitle(unit, from)
    // a picked span longer than two months reads better by month than as a wall of days
    const finer = unit === 'year' || (picked && to > step('month', from, 2)) ? 'month' : 'day'
    const parts = t.buckets(this.log, finer, from, to), whole = t.total(parts, from)
    const against = t.comparison(this.log, { from, to, unit })
    const row = (label, key) => html`<tr><th scope="row">${label}</th>${against.columns.map(c => html`<td class="num">${t.change(whole[key], c[key])}</td>`)}</tr>`
    return {
      title,
      markup: html`<div class="pairs">${group('Total', list(bucketRow(whole, title)))}
        ${against && group('Compared with', html`<div class="card"><table><thead><tr><td></td>${against.columns.map(c =>
          html`<th scope="col">${c.unit ? periodTitle(c.unit, c.from) : spanTitle(c.from, c.to)}</th>`)}</tr></thead>
          <tbody>${row('Distance', 'km')}${row('Energy', 'used')}</tbody></table></div>`, {
          note: against.daysSoFar && `The period is still running, so each is compared over its first ${against.daysSoFar === 1 ? 'day' : `${against.daysSoFar} days`}.`,
        })}
        ${parts.length > 0 && group(finer === 'month' ? 'By month' : 'By day', list(parts.map(b =>
          bucketRow(b, periodTitle(finer, b.start), finer === 'day' && `#/statistics/${path}/day=${isoDay(b.start)}`))), { wide: true })}</div>`,
    }
  }

  drives(path, drives, dated) {
    return html`<div class="card rows plain">${drives.map(d => html`<a class="item" href="#/statistics/${path}/${t.drivePath(d)}">
      <div class="body">${driveBody(d, this.log.heaterDrives?.has(d.drive_id), dated && f.day(d.start_date))}</div>${chevron}</a>`)}</div>`
  }

  day(path, value) {
    const day = fromIsoDay(value)
    if (day == null) return null
    const drives = this.log.drives.filter(d => startOf('day', d.start_date) === day).sort((a, b) => b.start_date - a.start_date)
    return {
      title: f.day(day), routes: drives.map(t.drivePath),
      markup: drives.length ? this.drives(path, drives) : nothing('road', 'No drives this day'),
    }
  }

  charging(path) {
    const { drives, charges, groups } = this.log
    const s = t.chargingSums(charges, groups, drives), places = t.chargingPlaces(groups), grid = t.heat(charges, c => c.charge_energy_added)
    const kinds = [['AC', 'DC'], ['green', 'red']]
    const both = format => ([ac, dc]) => html`${format(ac)} / ${format(dc)}`
    const at = name => `#/statistics/${path}/at=${encodeURIComponent(name)}`
    return {
      title: 'Charging statistics',
      markup: html`<div class="pairs">
        ${s.cost > 0 && group('Costs', html`<div class="card lines">
          <div>Total<span class="num">${f.cost(s.cost)}</span></div>${split(s.costs, ...kinds)}
          <div>Per kWh<span class="num"><span class="green">${f.cost(s.perKwh[0], 2)}</span> / <span class="red">${f.cost(s.perKwh[1], 2)}</span></span></div>
          ${s.per100 != null && html`<div>Per 100 km<span class="num">${f.cost(s.per100, 2)}</span></div>`}</div>`,
        { note: s.unpriced > 0 && `${s.unpriced} of ${groups.length} charges have no recorded cost and count as free.` })}
        ${group('Most energy', list(places.energy.map(p => place({ href: at(p.name), title: p.name, detail: p.count, value: f.kwh(p.energy), tint: 'green' }))))}
        ${places.cost.length > 0 && group('Most expensive', list(places.cost.map(p =>
          place({ href: at(p.name), title: p.name, detail: f.kwh(p.energy), value: f.cost(p.cost), tint: 'blue' }))))}
        ${group('AC / DC', html`<div class="card lines">${split(s.energy, ...kinds)}
          <div>Energy<span class="num">${both(f.kwh)(s.energy)}</span></div>
          <div>Time<span class="num">${both(f.duration)(s.minutes)}</span></div>
          <div>Charges<span class="num">${both(f.number)(s.counts)}</span></div></div>`)}
        ${group('When you charge', heatmap(grid, 'green'), { reading: 'heat', note: 'Energy added per weekday and hour, across every charge.', wide: true })}</div>`,
      start(sheet) { readHeat(sheet, grid, f.kwh) },
    }
  }

  destinations(path) {
    const { drives } = this.log
    const { visited, furthest } = t.destinations(drives)
    const halves = [drives.filter(d => !t.isWeekend(d.start_date)), drives.filter(d => t.isWeekend(d.start_date))]
    const km = halves.map(half => m.sum(half.map(m.driven))), minutes = halves.map(half => m.sum(half.map(d => d.duration_min ?? 0)))
    const grid = t.heat(drives, m.driven)
    const to = name => `#/statistics/${path}/to=${encodeURIComponent(name)}`
    return {
      title: 'Destinations',
      markup: html`<div class="pairs">
        ${group('Most visited', list(visited.map(p => place({ href: to(p.name), title: p.name, detail: f.distance(p.km, 0), value: p.count, tint: 'blue' }))))}
        <div>${furthest.length > 0 && group('Most distance', list(furthest.map(p => place({ href: to(p.name), title: p.name, detail: p.count, value: f.distance(p.km, 0), tint: 'blue' }))))}
        ${group('Weekdays / Weekend', html`<div class="card lines">${split(km, ['Weekdays', 'Weekend'], ['blue', 'orange'])}
          <div>Distance<span class="num">${km.map(x => f.distance(x, 0)).join(' / ')}</span></div>
          <div>Time<span class="num">${minutes.map(f.duration).join(' / ')}</span></div>
          <div>Drives<span class="num">${halves.map(half => f.number(half.length)).join(' / ')}</span></div></div>`)}</div>
        ${group('When you drive', heatmap(grid, 'blue'), { reading: 'heat', note: 'Distance driven per weekday and hour, across every drive.', wide: true })}</div>`,
      start(sheet) { readHeat(sheet, grid, x => f.distance(x, 0)) },
    }
  }

  arrivals(path, name) {
    const drives = this.log.drives.filter(d => (d.end_address ?? 'Unknown location') === name).sort((a, b) => b.start_date - a.start_date)
    return {
      title: name, routes: drives.map(t.drivePath),
      markup: html`${group('Total', lines([['Drives', f.number(drives.length)], ['Distance', f.distance(m.sum(drives.map(m.driven)))],
        ['Time', f.duration(m.sum(drives.map(d => d.duration_min ?? 0)))]]))}${this.drives(path, drives, true)}`,
    }
  }

  chargesAt(path, name) {
    const here = this.log.charges.filter(c => (c.address ?? 'Unknown location') === name)
    const groups = m.stitch(here, this.log.drives, this.log.stillPlugged).reverse()
    const heated = g => g.ids.some(id => this.log.heaterCharges?.has(id))
    return {
      title: name, routes: groups.map(t.chargePath),
      markup: html`${chargeSummary(groups, 'Total')}<div class="card rows plain">${groups.map(g =>
        html`<a class="item" href="#/statistics/${path}/${t.chargePath(g)}"><div class="body">${chargeBody(g, heated(g), f.day(g.start))}</div>${chevron}</a>`)}</div>`,
    }
  }

  consumption(kind) {
    const list = t.samples(this.log.drives, kind), bands = t.bands(list, kind)
    const title = kind === 'speed' ? 'Speed and consumption' : 'Temperature and consumption'
    if (!bands.length) return { title, markup: nothing(kind === 'speed' ? 'gaugeHigh' : 'thermometer', `No ${kind} data`) }

    const average = t.average(bands), km = m.sum(bands.map(b => b.km))
    const speed = kind === 'speed'
    const label = b => !speed ? `${f.number(b.from)} to ${f.number(b.to)}°` : b.from === t.topSpeed ? `${b.from} km/h and up` : `${b.from}–${b.to} km/h`
    // speed runs green through amber to red on a fixed scale, so town speeds never turn
    // red just because every drive was slow. temperature runs over what the log holds
    const [coldest, warmest] = [bands[0].from, bands.at(-1).from]
    const color = b => speed
      ? `hsl(${130 - 130 * Math.min(b.from / t.topSpeed, 1)} 76% 58.5%)`
      : warmest > coldest ? `hsl(${223 - 216 * (b.from - coldest) / (warmest - coldest)} 87% 62%)` : 'var(--purple)'

    const cold = !speed && t.fifth(list, true), warm = !speed && t.fifth(list, false)
    const difference = cold && warm?.wh > 0 ? (cold.wh / warm.wh - 1) * 100 : null
    const reach = x => `${f.temp(x.low)} to ${f.temp(x.high)}`
    const grouped = speed ? 'average speed: the distance over the whole drive, stops included' : 'outside temperature'
    const share = speed ? 'Share of the distance' : 'Distance'
    return {
      title,
      markup: html`<div class="pairs">
        ${group('Consumption', html`<div class="card lines"><div class="plot"></div>
          <div>Average<span class="num">${f.consumption(average)}</span></div><div>Drives<span class="num">${f.number(list.length)}</span></div>
          <div>Period<span class="num">${f.monthSpan(...ends(list.map(s => s.at)))}</span></div></div>`, {
          reading: 'wh', wide: true,
          note: `Net consumption for every drive of at least a kilometre, grouped by ${grouped}. Groups with fewer than three drives are hidden. The dashed line marks the average.`,
        })}
        ${difference != null && group('Cold against warm', html`<div class="card rows plain">
          ${place({ title: 'Coldest fifth', detail: reach(cold), value: f.consumption(cold.wh), tint: 'cyan' })}
          ${place({ title: 'Warmest fifth', detail: reach(warm), value: f.consumption(warm.wh), tint: 'orange' })}
          <div class="place"><span><b>Difference</b></span><span class="num second">${difference >= 0 && '+'}${f.pct(difference, 0)}</span></div></div>`,
        { note: 'The fifth of the distance driven in the coldest weather against the fifth driven in the warmest.' })}
        ${group(share, html`<div class="card"><div class="plot blue"></div></div>`, {
          reading: 'km', wide: difference == null, note: `How much of the driving happened at each ${kind}.`,
        })}</div>`,
      start(sheet) {
        const [first, second] = sheet.querySelectorAll('.plot')
        const readings = ['wh', 'km'].map(key => sheet.querySelector(`[data-reading=${key}]`))
        const charts = []
        const read = band => {
          charts.forEach(c => c.mark(band))
          readings[0].textContent = band ? `${label(band)} · ${f.consumption(band.wh)}` : ''
          readings[1].textContent = band ? `${label(band)} · ${speed ? f.pct(band.km / km * 100, 0) : f.distance(band.km, 0)} · ${band.count} drives` : ''
        }
        const across = {
          bands, onRead: read,
          tick: at => !speed ? `${f.number(at)}°` : at < t.topSpeed || warmest < t.topSpeed ? at : at === t.topSpeed ? `${at}+` : '',
        }
        charts.push(
          bandChart(first, { ...across, height: 260, value: b => b.wh, color, rule: [average, 'Average'], unit: 'Wh/km', label: `${title}, by group` }),
          bandChart(second, { ...across, height: 160, value: b => speed ? b.km / km * 100 : b.km, unit: speed ? '%' : 'km', label: share }),
        )
        return charts
      },
    }
  }

  records(path, value) {
    const { drives, groups, peaks } = this.log
    const yearOf = at => new Date(at).getFullYear()
    const years = [...new Set([...drives.map(d => yearOf(d.start_date)), ...groups.map(g => yearOf(g.start))])].sort((a, b) => b - a)
    const year = value && Number(value)
    const inYear = at => !year || yearOf(at) === year
    const rows = records => list(records.map(r => place({ ...r, href: `#/statistics/${path}/${r.path}` })))
    const driving = t.drivingRecords(drives.filter(d => inYear(d.start_date)), day => `day=${isoDay(day)}`)
    const charging = t.chargingRecords(groups.filter(g => inYear(g.start)), peaks)
    const choice = (href, title, on) => html`<a href="#/statistics/${href}" ${on && html`aria-current="page"`}>${title}</a>`
    return {
      title: 'Personal records',
      markup: html`${years.length > 1 && html`<nav class="segment years" aria-label="Period">${choice('records', 'All time', !year)}${years.map(y => choice(`records=${y}`, y, y === year))}</nav>`}
        ${driving.length || charging.length ? '' : nothing('trophy', 'No records yet')}
        <div class="pairs">${driving.length > 0 && group('Driving', rows(driving), {
          note: 'The most efficient drive counts drives of 10 to 50 km, the most efficient long drive those of 50 km or more, the coldest and the hottest those of at least 5 km.',
        })}
        ${charging.length > 0 && group('Charging', rows(charging), {
          note: 'A charge is counted the way the timeline shows it, with top-ups on the same cable joined. The cheapest per kWh counts charges of at least 5 kWh that have a cost.',
        })}</div>`,
    }
  }
}

const ends = times => [times.reduce((a, b) => Math.min(a, b)), times.reduce((a, b) => Math.max(a, b))]

function readSpan(text) {
  const [from, to] = (text ?? '').split('..').map(fromIsoDay)
  return from != null && to != null && from <= to ? [from, to] : null
}
