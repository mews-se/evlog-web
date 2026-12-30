import { html } from './html.js'
import { icon } from './icons.js'
import { failure } from './parts.js'
import { driveBody, chargeBody, chargeSummary } from './rows.js'
import * as api from './api.js'
import * as f from './format.js'
import * as m from './model.js'
import { startOf, step } from './calendar.js'

const filters = { all: 'All', drive: 'Drives', charge: 'Charges' }
const periods = { week: 'Last week', month: 'Last month', year: 'This year', all: 'All time' }

function periodStart(period) {
  const today = startOf('day', Date.now())
  return { week: step('week', today, -1), month: step('month', today, -1), year: startOf('year', today) }[period] ?? null
}

const quiet = (title, figures, below) => html`<p><span>${title}</span><span class="push num second">${figures}</span></p>
  ${below && html`<p class="second"><span class="cut">${below}</span></p>`}`

const row = {
  drive: e => html`<a class="entry" href="#/${e.route}">${icon('carDisc', 'mark blue')}<div class="body">${driveBody(e.drive, e.heated)}</div>${icon('right', 'third')}</a>`,
  charge: e => html`<a class="entry" href="#/${e.route}">${icon('boltDisc', `mark ${e.group.isDC ? 'red' : 'green'}`)}<div class="body">${chargeBody(e.group, e.heated)}</div>${icon('right', 'third')}</a>`,
  park: e => html`<div class="entry quiet">${icon('parkDisc', 'mark gray')}<div class="body">${quiet(`Parked ${f.duration(e.minutes)}`,
    [e.drop && `−${e.drop} %`, e.kWh != null && f.energy(e.kWh)].filter(Boolean).join(' · '), e.place)}</div></div>`,
  missing: e => html`<div class="entry quiet">${icon('questionDisc', 'mark gray')}<div class="body">${quiet(`No data for ${f.duration(e.minutes)}`,
    f.distance(e.km), e.from && e.to && `${e.from} → ${e.to}`)}</div></div>`,
  update(e) {
    const version = e.update.version?.split(' ')[0]
    const body = html`${icon('downDisc', 'mark purple')}<div class="body">${quiet(`Updated to ${version || '–'}`,
      e.end != null && f.duration((e.end - e.start) / 6e4), `${f.time(e.start)} – ${f.time(e.end)}`)}</div>`
    return version
      ? html`<a class="entry quiet" target="_blank" rel="noopener" href="https://www.notateslaapp.com/software-updates/version/${encodeURIComponent(version)}/release-notes">${body}${icon('link', 'third')}</a>`
      : html`<div class="entry quiet">${body}</div>`
  },
}

const day = d => html`<section class="day"><h2><span class="cut">${f.day(d.date)}</span>
    ${d.km != null && html`<span class="num">${icon('road')}${f.distance(d.km, d.km < 10 ? 1 : 0)}</span>`}
    ${d.kWh != null && html`<span class="num">${icon('bolt')}${f.kwh(d.kWh)}</span>`}</h2>
  <div class="card rows">${d.entries.map(e => row[e.kind](e))}</div></section>`

export class Timeline {
  filter = 'all'
  period = localStorage.getItem('period') in periods ? localStorage.getItem('period') : 'month'
  // the flow as a run of details, newest first, for stepping from one to the next
  routes = []

  constructor(pane, onChange) {
    this.pane = pane
    this.onChange = onChange
    pane.innerHTML = html`<header class="bar"><div class="segment" role="group" aria-label="Show">
        ${Object.entries(filters).map(([key, title]) => html`<button type="button" data-filter="${key}" aria-pressed="${key === this.filter}">${title}</button>`)}</div>
      <div class="period"><label>${icon('calendar')}<select aria-label="Period">
        ${Object.entries(periods).map(([key, title]) => html`<option value="${key}">${title}</option>`)}</select>${icon('updown')}</label>
        <span class="second" id="reach"></span></div></header><div id="days"></div>`
    const select = pane.querySelector('select')
    select.value = this.period
    select.addEventListener('change', () => {
      this.period = select.value
      localStorage.setItem('period', this.period)
      this.load()
    })
    pane.querySelector('.segment').addEventListener('click', e => {
      const button = e.target.closest('button')
      if (!button) return
      // tapping the segment already chosen is the way back to the top
      if (button.dataset.filter === this.filter) return pane.scrollTo({ top: 0, behavior: 'smooth' })
      this.filter = button.dataset.filter
      for (const b of pane.querySelectorAll('.segment button')) b.setAttribute('aria-pressed', b === button)
      this.render()
      pane.scrollTop = 0
    })
  }

  async load() {
    const since = periodStart(this.period)
    const run = this.run = Symbol()
    this.loaded = Date.now()
    this.pane.querySelector('#reach').innerHTML = html`<span class="spin" role="status" aria-label="Loading"></span>`
    try {
      const [drives, charges, efficiency, updates] = await Promise.all([api.drives(since), api.charges(since),
        // a failure among these costs a figure or a row, not the flow
        api.efficiency().catch(() => null), api.updates().catch(() => [])])
      if (run !== this.run) return
      this.updates = updates.filter(u => u.start_date != null && u.start_date >= (since ?? 0))
        .map(update => ({ kind: 'update', update, start: update.start_date, end: update.end_date }))
      this.efficiency = efficiency
      const build = (heaterDrives, heaterCharges, coldCharges, stillPlugged) => {
        this.drives = drives.map(d => ({ ...m.driveEntry(d), heated: heaterDrives?.has(d.drive_id) }))
        this.groups = m.stitch(charges, drives, stillPlugged ?? new Set())
        this.charges = this.groups.map(g => ({ ...m.chargeEntry(g, coldCharges), heated: g.ids.some(id => heaterCharges?.has(id)) }))
        this.render()
      }
      // on a slow host the scans behind these hold up the lists, so they wait their turn.
      // a reload keeps the last answers in the meantime
      if (this.extras) build(...this.extras)
      else build()
      this.extras = await Promise.all([api.heaterDrives(), api.heaterCharges(), api.coldCharges(), api.stillPlugged()])
      if (run === this.run) build(...this.extras)
    } catch (error) {
      if (run !== this.run) return
      this.loaded = 0
      this.pane.querySelector('#reach').textContent = ''
      this.pane.querySelector('#days').innerHTML = failure(error.message)
    }
  }

  render() {
    // an update happens while the car stands, so it goes in without splitting the parked stretch
    const entries = {
      all: () => [...m.withGaps([...this.drives, ...this.charges], this.efficiency), ...this.updates],
      drive: () => this.drives,
      charge: () => this.charges,
    }[this.filter]()
    const days = m.byDay(entries, f.startOfDay)
    this.routes = days.flatMap(d => d.entries).filter(e => e.route).map(e => e.route)
    const from = periodStart(this.period) ?? days.at(-1)?.entries.at(-1).start
    this.pane.querySelector('#reach').textContent = from == null ? '' : `From ${f.shortDate(from)}`
    this.pane.querySelector('#days').innerHTML = days.length
      ? html`${this.filter === 'charge' && chargeSummary(this.groups, periods[this.period])}${days.map(day)}
        <p class="foot">${this.period === 'all' ? 'That is everything TeslaMate has recorded.' : 'Older entries are outside the period.'}</p>`
      : html`<div class="empty">${icon('timeline')}<b>${this.period === 'all' ? 'No activity yet' : 'Nothing in this period'}</b>${this.period !== 'all' && 'Choose a longer period above.'}</div>`
    this.onChange()
  }

  get first() { return this.routes[0] ?? null }

  // brings the entry into view the first time it is chosen, not when the list reloads
  select(route) {
    this.pane.querySelector('[aria-current]')?.removeAttribute('aria-current')
    const link = route && this.pane.querySelector(`a[href="#/${route}"]`)
    link?.setAttribute('aria-current', 'true')
    if (link && route !== this.selected) link.scrollIntoView({ block: 'nearest' })
    if (link || !route) this.selected = route
  }
}
