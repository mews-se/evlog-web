import { html } from './html.js'
import { icon } from './icons.js'
import { tile, chevron, group, lines, list, waiting, nothing, failure } from './parts.js'
import { daySection, releaseNotes } from './rows.js'
import { lineChart, bandChart, distanceTicks, monthTicks } from './chart.js'
import * as api from './api.js'
import * as f from './format.js'
import * as m from './model.js'
import * as w from './wear.js'
import { step, fromIsoDay } from './calendar.js'

// the pages behind the overview's tiles, the two maps apart

const chart = (title, reading, note, tint = '') => html`<div class="card chart"><p><b>${title}</b><span class="num second" data-reading="${reading}"></span></p>
  <div class="plot ${tint}"></div><p class="note">${note}</p></div>`
const near = (points, x) => points.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a)
const reader = (sheet, key) => text => { sheet.querySelector(`[data-reading=${key}]`).textContent = text }

export async function battery() {
  const [health, readings, levels] = await Promise.all([api.health(), api.capacity(), api.levels()])
  if (!health) return { title: 'Battery', markup: nothing('health', 'Not enough charging data yet') }

  const lost = w.degradation(health), whenNew = health.whenNew * health.perKm
  const points = (readings ?? []).map(r => ({ x: r.km, y: r.range * health.perKm }))
  const times = levels ?? []
  const enough = points.length >= 5
  return {
    title: 'Battery',
    markup: html`<div class="tiles">
        ${tile('health', 'teal', 'Degradation', f.pct(lost), 'teal')}
        ${tile('heart', 'green', 'Battery health', f.pct(lost == null ? null : 100 - lost), 'green')}
        ${tile('bolt', 'blue', 'Capacity now', f.kwh(health.now * health.perKm))}
        ${tile('boltClock', 'gray', 'Capacity when new', f.kwh(whenNew))}
        ${tile('route', 'blue', 'Range at 100 %', f.distance(health.now, 0))}
        ${tile('fall', 'orange', 'Range lost', f.distance(Math.max(0, health.whenNew - health.now), 0))}</div>
      <div class="pairs">
        <div>${enough && chart('Capacity over mileage', 'capacity', 'One reading per finished charge: the rated range at its end, scaled to a full battery and turned into capacity. The line is the median of the nearest readings, so a slope shows through the noise.', 'blue')}
          <p class="note">Estimated from the rated range at the end of each charge, scaled to a full battery: when new is the strongest of those readings, now is the average of your last 20 charges. Cell chemistry and temperature make single readings noisy.</p></div>
        ${times.length > 0 && html`<div><div class="tiles two">
            ${tile('battery', 'orange', 'Above 80 %', f.pct(w.levelShare(times, level => level > 80)))}
            ${tile('batteryLow', 'orange', 'Below 20 %', f.pct(w.levelShare(times, level => level < 20)))}</div>
          ${chart('Time at each charge level', 'level', 'Every stored level counts until the next reading, so a parked car counts for the level it sat at. Orange is the time outside the twenty to eighty band.')}</div>`}</div>`,
    start(sheet) {
      const plots = [...sheet.querySelectorAll('.plot')], live = []
      if (enough) {
        const read = reader(sheet, 'capacity')
        // the axis follows the readings, or a battery that loses a few of its eighty kWh
        // would be a flat line along the top
        const ys = [...points.map(p => p.y), whenNew], low = Math.min(...ys), high = Math.max(...ys), pad = Math.max(1, (high - low) * 0.15)
        const middle = w.trend(points)
        const curve = lineChart(plots.shift(), {
          lines: [{ points, tint: 'blue', dots: true }, ...(middle.length ? [{ points: middle, tint: 'blue' }] : [])],
          range: [low - pad, high + pad], along: distanceTicks, count: 4, height: 220, unit: 'kWh', rule: [whenNew, 'Capacity when new'],
          label: 'Capacity against the odometer',
          onRead(x) {
            curve.mark(x)
            read(x == null ? '' : `${f.distance(x, 0)} · ${f.kwh(near(middle.length ? middle : points, x).y)}`)
          },
        })
        live.push(curve)
      }
      if (times.length) {
        const read = reader(sheet, 'level')
        const columns = bandChart(plots.shift(), {
          bands: w.levelBands(times), value: b => b.share, color: b => `var(--${b.outside ? 'orange' : 'blue'})`,
          tick: at => at % 20 ? '' : `${at} %`, unit: '% of the time', height: 200, label: 'Share of the time at each charge level',
          onRead(band) {
            columns.mark(band)
            read(band ? `${band.from ? band.from + 1 : 0}–${band.to} % · ${f.pct(band.share)} of the time` : '')
          },
        })
        live.push(columns)
      }
      return live
    },
  }
}

const wheels = [['Front left', 'blue'], ['Front right', 'orange'], ['Rear left', 'green'], ['Rear right', 'pink']]
const spans = { quarter: ['3 months', 92], year: ['Year', 366], all: ['All', Infinity] }

export async function tyres() {
  const days = await api.tyres()
  if (!days.length) return { title: 'Tyre pressure', markup: nothing('tyre', 'No tyre pressures yet') }

  const latest = days.at(-1), behind = w.drift(days), smooth = w.smoothed(days)
  return {
    title: 'Tyre pressure',
    markup: html`${group(null, html`<div class="card wheels">
        <dl>${wheels.map(([name, tint], i) => html`<div><dt>${name}</dt><dd class="num ${tint}">${f.pressure(latest.bar[i])}</dd></div>`)}</dl>
        <p>${behind
          ? html`${icon('warning', 'orange')}${wheels[behind.wheel][0]} has been ${f.pressure(behind.gap)} below the other three on ${behind.days} of the last 7 days with readings.`
          : html`${icon('checkDisc', 'green')}None of the four has fallen behind the other three over the last 7 days with readings.`}</p></div>`,
      { note: `The median of each tyre on ${f.date(latest.day)}, the last day with readings.` })}
      ${group(null, html`<div class="card chart"><div class="segment wide" role="group" aria-label="Range">${Object.entries(spans).map(([key, [title]]) =>
        html`<button type="button" data-span="${key}">${title}</button>`)}</div>
        <p class="reading num" data-reading="day"></p><div class="plot"></div>
        <p class="legend four">${wheels.map(([name, tint]) => html`<span class="${tint}"><i></i>${name}<b class="num"></b></span>`)}</p></div>`,
      { note: 'Each line is a tyre\'s daily median pressure, averaged over seven days with readings. Pressure follows the outside temperature, so the four rise and fall together and their lines lie close. The note above warns when one tyre\'s daily median sits 0.2 bar below the other three on three of the last seven such days.' })}`,
    start(sheet) {
      let curve = null
      const figures = sheet.querySelectorAll('.legend b'), read = reader(sheet, 'day')
      function draw(span) {
        curve?.remove()
        for (const button of sheet.querySelectorAll('[data-span]')) button.setAttribute('aria-pressed', button.dataset.span === span)
        const reach = spans[span][1], from = reach === Infinity ? -Infinity : step('day', latest.day, -reach)
        const shown = smooth.filter(d => d.day >= from)
        const bars = shown.flatMap(d => d.bar)
        // on the nearest tenths outside, with some air when all is flat
        let low = Math.floor(Math.min(...bars) * 10 + 1e-6) / 10, high = Math.ceil(Math.max(...bars) * 10 - 1e-6) / 10
        if (high - low < 0.15) { low -= 0.1; high += 0.1 }
        // the listeners of the last span go with its element
        const plot = sheet.querySelector('.plot'), fresh = plot.cloneNode(false)
        plot.replaceWith(fresh)
        curve = lineChart(fresh, {
          lines: wheels.map(([, tint], i) => ({ tint, points: shown.map(d => ({ x: d.day, y: d.bar[i] })) })),
          range: [low, high], along: monthTicks, count: 4, format: x => f.number(x, 1), unit: 'bar', height: 240, label: 'Pressure of the four tyres over time',
          onRead(x) {
            curve.mark(x)
            const day = shown.find(d => d.day === x)
            figures.forEach((figure, i) => { figure.textContent = day ? f.number(day.bar[i], 2) : '' })
            read(day ? f.date(day.day) : '')
          },
        })
      }
      draw('year')
      sheet.querySelector('.segment').addEventListener('click', e => {
        const span = e.target.closest('button')?.dataset.span
        if (span) draw(span)
      })
      return [{ remove: () => curve.remove() }]
    },
  }
}

export async function countries() {
  const found = await api.countries()
  if (!found?.length) return { title: 'Countries', markup: nothing('globe', 'No countries yet') }
  return {
    title: 'Countries',
    markup: group(null, list(found.map(c => html`<a class="place country" href="#/countries/${c.code}"><span class="flag">${f.flag(c.code)}</span>
      <span><b class="cut">${f.country(c.code)}</b><small class="cut num">${f.number(c.drives)} drives · last ${f.date(c.last)}</small></span>
      <strong class="num blue">${f.distance(c.km, 0)}</strong>${chevron}</a>`)), { note: 'Counted from where each drive ended.' }),
  }
}

// the drives and the charges of one country in the timeline's own rows. parking is left
// out, between two entries in one country the car may well have been in another
export function country({ log, error }, code) {
  const title = `${f.flag(code)} ${f.country(code)}`
  if (!log?.borders) return { title, markup: error ? failure(error) : log && !log.waiting ? nothing('globe', 'Nothing here yet') : waiting }
  const here = kind => id => log.borders[kind].get(id)?.includes(code)
  const drives = log.drives.filter(d => here('drive')(d.drive_id)).map(d => ({ ...m.driveEntry(d), heated: log.heaterDrives?.has(d.drive_id) }))
  const charges = log.groups.filter(g => g.ids.some(here('charge'))).map(g => ({ ...m.chargeEntry(g), heated: g.ids.some(id => log.heaterCharges?.has(id)) }))
  const days = m.byDay([...drives, ...charges], f.startOfDay)
  const route = e => e.route.replace('/', '=')
  return {
    title, routes: days.flatMap(d => d.entries).map(route),
    markup: days.length ? html`<div class="flow">${days.map(d => daySection(d, e => `#/countries/${code}/${route(e)}`))}
      <p class="foot">Drives that started or ended in the country, and the charges there.</p></div>` : nothing('globe', 'Nothing here yet'),
  }
}

export async function software() {
  const [updates, status] = await Promise.all([api.updates(), api.status().catch(() => null)])
  const short = version => version?.split(' ')[0] || null
  const installed = short(status?.car_versions?.version)
  const sorted = [...updates].sort((a, b) => (b.start_date ?? -Infinity) - (a.start_date ?? -Infinity))
  if (!sorted.length) return { title: 'Software', markup: nothing('chip', 'No updates yet') }

  // the middle gap between one update and the next
  const starts = sorted.map(u => u.start_date).filter(at => at != null)
  const gaps = starts.slice(1).map((at, i) => starts[i] - at).sort((a, b) => a - b), half = gaps.length >> 1
  const days = gaps.length && Math.floor((gaps.length % 2 ? gaps[half] : (gaps[half - 1] + gaps[half]) / 2) / 864e5)
  const row = update => {
    const version = short(update.version)
    const text = html`<span><b class="strong">${version ?? '–'}${version && version === installed && html`<i class="kind green">Installed</i>`}</b><small>${f.date(update.end_date ?? update.start_date)}</small></span>`
    return version ? html`<a class="place version" href="${releaseNotes(version)}" target="_blank" rel="noopener">${text}${icon('link', 'third')}</a>` : html`<div class="place">${text}</div>`
  }
  return {
    title: 'Software',
    markup: html`${lines([['Updates', f.number(sorted.length)], gaps.length > 0 && ['Median time between updates', `${f.number(days)} ${days === 1 ? 'day' : 'days'}`]])}
      ${group('Installed versions', list(sorted.map(row)), { note: 'Release notes come from notateslaapp.com, which is not affiliated with Tesla or TeslaMate.' })}`,
  }
}

const yesNo = value => value == null ? null : value ? 'Yes' : 'No'
// "DeepBlue" reads as "Deep Blue" and "Pinwheel18CapKit" as "Pinwheel 18 Cap Kit",
// while a run of capitals like MOSFET is left alone
const pretty = raw => raw?.replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])/g, ' ') || null

const section = (title, pairs, note) => {
  const known = pairs.filter(([, value]) => value != null)
  return known.length > 0 && group(title, lines(known), { note })
}

export async function spec() {
  const [status, car, marketingName] = await Promise.all([api.status().catch(() => null), api.thisCar(), api.marketingName()])
  const detail = key => status?.car_details?.[key] ?? car?.car_details?.[key]
  const model = detail('model'), efficiency = detail('efficiency')
  const exterior = car?.car_exterior ?? {}, stats = car?.teslamate_stats ?? {}
  const since = fromIsoDay(car?.teslamate_details?.inserted_at?.slice(0, 10))
  const count = value => value == null ? null : f.number(value)
  const lifetime = [
    ['Logged since', since == null ? null : f.date(since)], ['Drives', count(stats.total_drives)],
    ['Charges', count(stats.total_charges)], ['Software updates', count(stats.total_updates)],
  ]
  const known = note => html`${section('Exterior', [
    ['Color', pretty(exterior.exterior_color)], ['Wheels', pretty(exterior.wheel_type)], ['Spoiler', pretty(exterior.spoiler_type)],
  ])}${section('Lifetime', lifetime, note)}`
  // the digit in an interior called Black2 is Tesla's generation of it, not a shade
  const all = c => html`
    ${section('Drivetrain', [['Front motor', pretty(c.front_drive_unit)], ['Rear motor', pretty(c.rear_drive_unit)],
      ['Performance package', pretty(c.performance_package)], ['Ludicrous mode', yesNo(c.has_ludicrous_mode)], ['Air suspension', yesNo(c.has_air_suspension)]])}
    ${section('Exterior', [['Color', pretty(c.exterior_color)], ['Trim', pretty(c.exterior_trim)], ['Roof', pretty(c.roof_color)],
      ['Wheels', pretty(c.wheel_type)], ['Spoiler', pretty(c.spoiler_type)], ['Headlamps', pretty(c.headlamp_type)]])}
    ${section('Interior', [['Trim', pretty(c.interior_trim_type?.replace(/\d+/g, ''))],
      ['Rear seat heaters', yesNo(c.rear_seat_heaters == null ? null : c.rear_seat_heaters > 0)], ['Seat cooling', yesNo(c.has_seat_cooling)],
      ['Third row seats', c.third_row_seats === 'None' ? null : pretty(c.third_row_seats)]])}
    ${section('Charging', [['Charge port', c.charge_port_type?.toUpperCase()], ['Motorized charge port', yesNo(c.motorized_charge_port)]])}
    ${section('Assistance', [['Driver assist', pretty(c.driver_assist)], ['Efficiency package', pretty(c.efficiency_package)]], 'From the car, via Tessie.')}
    ${section('Lifetime', [...lifetime, ['Energy used', c.lifetime_energy_used == null ? null : `${f.number(c.lifetime_energy_used)} kWh`]])}`

  return {
    title: status?.display_name ?? car?.name ?? 'Car',
    markup: html`<div class="pairs" id="spec">${section(null, [
      ['Model', model && ['Model', model, marketingName].filter(Boolean).join(' ')], ['Trim', detail('trim_badging')?.toUpperCase()],
      ['VIN', detail('vin')], ['Efficiency', efficiency == null ? null : f.consumption(efficiency * 1000)],
    ])}${api.withTessie ? html`<div class="bare" id="more">${waiting}</div>`
      : known(!api.demo && 'With a Tessie key on the server, the car itself fills in the rest.')}</div>`,
    start(sheet) {
      if (!api.withTessie) return []
      api.configuration().then(c => {
        const more = sheet.querySelector('#more')
        if (more) more.outerHTML = c ? all(c) : known("Tessie didn't answer, so this is what TeslaMate knows.")
      })
      return []
    },
  }
}
