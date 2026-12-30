import { html } from './html.js'
import { icon } from './icons.js'
import { efficiencyTint } from './parts.js'
import * as f from './format.js'
import * as m from './model.js'

// a drive and a charge look the same in every list they stand in

const chip = (text, tint = 'plain', name) => html`<span class="chip ${tint}">${name && icon(name)}${text}</span>`
const heaterChip = html`<span class="chip red" title="Battery heater">${icon('heat', '', 'Battery heater')}</span>`

export function driveBody(drive, heated, day) {
  const efficiency = m.driveEfficiency(drive), battery = f.battery(drive.battery_details)
  return html`<p class="head"><span class="cut">${day && `${day} · `}${f.time(drive.start_date)} – ${f.time(drive.end_date)}</span><span class="push blue">${f.distance(m.driven(drive))}</span></p>
    <p class="second"><span class="cut">${drive.start_address ?? 'Unknown'} → ${drive.end_address ?? 'Unknown'}</span></p>
    <div class="chips">${chip(f.duration(drive.duration_min))}
      ${efficiency != null && chip(f.pct(efficiency, 0), efficiencyTint(efficiency))}
      ${battery && chip(battery, 'green')}
      ${heated && heaterChip}</div>`
}

// where the place is already the title of the list, the day takes its line
export function chargeBody(group, heated, title = group.address ?? 'Unknown location') {
  const tint = group.isDC ? 'red' : 'green', battery = f.battery(group.battery), joined = group.parts.length > 1
  return html`<p class="head"><span class="cut">${title}</span>
      <span class="push kind ${tint}">${group.isDC ? 'DC' : 'AC'}</span><span class="${tint}">+${f.kwh(group.added)}</span></p>
    <p class="second">${f.time(group.start)} – ${f.time(group.end)}</p>
    <div class="chips">${chip(f.duration(joined ? group.pluggedMinutes : group.minutes))}
      ${joined && chip(`×${group.parts.length}`, tint, 'parts')}
      ${battery && chip(battery, 'green')}
      ${group.cost != null && chip(f.cost(group.cost), 'blue')}
      ${heated && heaterChip}</div>`
}

export function chargeSummary(groups, title) {
  const t = m.chargeTotals(groups)
  const item = (label, value, tint) => html`<div><dt>${label}</dt><dd class="num ${tint}">${value}</dd></div>`
  return html`<div class="card summary"><p>${title}<span><span class="green">${t.ac} % AC</span> / <span class="red">${t.dc} % DC</span></span></p>
    <dl>${item('Cost', f.cost(t.cost), 'blue')}${item('Energy', f.kwh(t.energy), 'green')}${item('Charges', t.count, '')}</dl></div>`
}

export const releaseNotes = version => `https://www.notateslaapp.com/software-updates/version/${encodeURIComponent(version)}/release-notes`

const quiet = (title, figures, below) => html`<p><span>${title}</span><span class="push num second">${figures}</span></p>
  ${below && html`<p class="second"><span class="cut">${below}</span></p>`}`

const row = {
  drive: (e, href) => html`<a class="entry" href="${href(e)}">${icon('carDisc', 'mark blue')}<div class="body">${driveBody(e.drive, e.heated)}</div>${icon('right', 'third')}</a>`,
  charge: (e, href) => html`<a class="entry" href="${href(e)}">${icon('boltDisc', `mark ${e.group.isDC ? 'red' : 'green'}`)}<div class="body">${chargeBody(e.group, e.heated)}</div>${icon('right', 'third')}</a>`,
  park: e => html`<div class="entry quiet">${icon('parkDisc', 'mark gray')}<div class="body">${quiet(`Parked ${f.duration(e.minutes)}`,
    [e.drop && `−${e.drop} %`, e.kWh != null && f.energy(e.kWh)].filter(Boolean).join(' · '), e.place)}</div></div>`,
  missing: e => html`<div class="entry quiet">${icon('questionDisc', 'mark gray')}<div class="body">${quiet(`No data for ${f.duration(e.minutes)}`,
    f.distance(e.km), e.from && e.to && `${e.from} → ${e.to}`)}</div></div>`,
  update(e) {
    const version = e.update.version?.split(' ')[0]
    const body = html`${icon('downDisc', 'mark purple')}<div class="body">${quiet(`Updated to ${version || '–'}`,
      e.end != null && f.duration((e.end - e.start) / 6e4), `${f.time(e.start)} – ${f.time(e.end)}`)}</div>`
    return version
      ? html`<a class="entry quiet" target="_blank" rel="noopener" href="${releaseNotes(version)}">${body}${icon('link', 'third')}</a>`
      : html`<div class="entry quiet">${body}</div>`
  },
}

// a day of the timeline, with everything that happened in it
export const daySection = (d, href = e => `#/${e.route}`) => html`<section class="day"><h2><span class="cut">${f.day(d.date)}</span>
    ${d.km != null && html`<span class="num">${icon('road')}${f.distance(d.km, d.km < 10 ? 1 : 0)}</span>`}
    ${d.kWh != null && html`<span class="num">${icon('bolt')}${f.kwh(d.kWh)}</span>`}</h2>
  <div class="card rows">${d.entries.map(e => row[e.kind](e, href))}</div></section>`
