import { html } from './html.js'
import { icon } from './icons.js'
import { tile, linkTile, failure } from './parts.js'
import { footer } from './footer.js'
import * as api from './api.js'
import * as f from './format.js'
import { packTemps } from './model.js'
import { degradation } from './wear.js'

const states = {
  driving: ['Driving', 'blue', 'wheel'],
  charging: ['Charging', 'green', 'bolt'],
  online: ['Online', '', 'car'],
  asleep: ['Asleep', 'second', 'moon'],
  suspended: ['Falling asleep', 'second', 'moon'],
  // newer cars report offline whenever they sleep, so it wears the same moon
  offline: ['Offline', 'second', 'moon'],
  updating: ['Updating', 'purple', 'downDisc'],
}

function carState(status) {
  if (status.charging_details?.charging_state?.toLowerCase() === 'charging') return states.charging
  return states[status.state] ?? [status.state ?? 'Unknown', 'second', 'question']
}

const batteryTint = level => level == null ? 'gray' : level <= 15 ? 'red' : level <= 30 ? 'orange' : 'green'

// the state name decides which line shows, not the percentage
function cable(charging, level) {
  const line = (name, tint, text) => html`<span class="${tint}">${icon(name)}${text}</span>`
  switch (charging?.charging_state?.toLowerCase()) {
    case 'charging': {
      const parts = [`${f.kwh(charging.charge_energy_added)} added`, `${Math.trunc(charging.charger_power ?? 0)} kW`]
      if (charging.time_to_full_charge > 0) parts.push(`${f.duration(charging.time_to_full_charge * 60)} left`)
      return line('bolt', 'green', parts.join(' · '))
    }
    case 'starting': return line('bolt', 'green', 'Starting to charge')
    case 'complete': return line('boltCheck', 'green', `Charge complete · ${f.pct(charging.charge_limit_soc ?? level, 0)}`)
    case 'stopped': {
      // the feed's "none" is year one, not null
      const start = Date.parse(charging.scheduled_charging_start_time)
      return start > 0
        ? line('boltClock', 'second', `Plugged in · starts at ${f.time(start)}`)
        : line('boltSlash', 'second', `Charging stopped · ${f.pct(level, 0)}`)
    }
    case 'nopower': return line('plug', 'orange', 'Plugged in · no power')
    default: return charging?.plugged_in && line('plug', 'second', 'Plugged in')
  }
}

// TeslaMate's own icon row, with its conditions: off simply does not appear
function glyphs(status, heater) {
  const flags = status.car_status ?? {}, climate = status.climate_details ?? {}, battery = status.battery_details ?? {}
  const tpms = status.tpms_details ?? {}
  return [
    [flags.sentry_mode, 'sentry', 'red', 'Sentry on'],
    [climate.is_preconditioning, 'fan', 'second', 'Preconditioning'],
    // the flag comes from the last stored position, so a sleeping car is not trusted with it
    [heater && !['asleep', 'offline'].includes(status.state), 'heat', 'red', 'Battery heater'],
    [climate.climate_keeper_mode === 'dog', 'paw', 'second', 'Dog Mode'],
    [battery.battery_level - battery.usable_battery_level > 2, 'snowflake', 'cyan', 'Reduced battery range'],
    [status.state !== 'driving' && flags.is_user_present, 'person', 'second', 'Driver present'],
    [status.charging_details?.plugged_in, 'plug', 'second', 'Plugged in'],
    [flags.windows_open, 'window', 'second', 'Windows open'],
    [flags.doors_open, 'door', 'second', 'Doors open'],
    [status.car_versions?.update_available, 'gift', 'second', 'Software update available'],
    [lowTyre(tpms), 'tyre', 'orange', 'Low tyre pressure'],
    [flags.healthy === false, 'warning', 'red', 'Health check failed'],
  ].filter(([on]) => on).map(([, name, tint, label]) => html`<span title="${label}">${icon(name, tint, label)}</span>`)
}

const tyres = ['fl', 'fr', 'rl', 'rr']
const lowTyre = tpms => tyres.some(t => tpms[`tpms_soft_warning_${t}`])
// teslamateapi sends 0 for a tyre the car has not reported
function pressures(tpms) {
  const bars = tyres.map(t => tpms?.[`tpms_pressure_${t}`])
  return bars.every(bar => bar > 0) ? bars : null
}

function ring(level, range) {
  const length = 2 * Math.PI * 60.5
  return html`<div class="ring ${batteryTint(level)}">
    <svg viewBox="0 0 132 132" aria-hidden="true">
      <defs><linearGradient id="charge"><stop stop-color="${batteryTint(level) === 'green' ? 'var(--ring-end)' : 'currentColor'}"/><stop offset="1" stop-color="currentColor"/></linearGradient></defs>
      <circle class="track" cx="66" cy="66" r="60.5"/>
      ${level > 0 && html`<path d="M66 5.5a60.5 60.5 0 1 1 0 121 60.5 60.5 0 1 1 0-121" fill="none" stroke="url(#charge)" stroke-width="11" stroke-linecap="round" stroke-dasharray="${length * level / 100} ${length}"/>`}
    </svg>
    <p><b>${level == null ? '–' : level + '%'}</b>${range != null && f.distance(range, 0)}</p></div>`
}

function batteryCard(status, { marketingName, heater, warmth }) {
  const battery = status.battery_details ?? {}
  const level = battery.usable_battery_level ?? battery.battery_level
  const range = battery.rated_battery_range
  const model = status.car_details?.model
  const variant = marketingName ?? status.car_details?.trim_badging?.toUpperCase()
  return html`<a class="card battery" href="#/range">
    ${ring(level, range)}
    ${range != null && level > 0 && html`<p class="small second">≈ ${f.distance(range / level * 100, 0)} at 100 %</p>`}
    ${warmth && html`<p class="small second">Battery at ${f.tempSpan(warmth.low, warmth.y)}</p>`}
    <div class="cable">${cable(status.charging_details, level)}<span class="glyphs">${glyphs(status, heater)}</span></div>
    <p class="more"><span class="blue">${icon('map')}Estimated range</span>${icon('right', 'third')}</p>
    <p class="model"><span>${model && ['Model', model, variant].filter(Boolean).join(' ')}</span><span>${status.odometer != null && f.distance(status.odometer, 0)}</span></p>
  </a>`
}

function tiles(status, { countries, health }) {
  const locked = status.car_status?.locked === true
  const climate = status.climate_details
  // the last finished drive is where the car is now
  const now = countries?.reduce((a, b) => b.last > a.last ? b : a, countries[0])
  // a page with nothing to show has no way in
  const way = (known, ...it) => known ? linkTile(...it) : tile(...it.slice(1))
  return html`<div class="tiles">
    ${tile(locked ? 'lock' : 'unlock', locked ? 'green' : 'orange', 'Lock', locked ? 'Locked' : 'Unlocked')}
    ${linkTile('#/visited', 'pin', 'blue', 'Location', status.car_geodata?.geofence || 'Unknown')}
    ${tile('thermometer', 'teal', 'Outside / inside', `${f.temp(climate?.outside_temp)} / ${f.temp(climate?.inside_temp)}`)}
    ${linkTile('#/tyres', 'tyre', lowTyre(status.tpms_details ?? {}) ? 'orange' : 'mint', 'Tyre pressure', f.pressureSpan(pressures(status.tpms_details)))}
    ${way(health, '#/battery', 'health', 'teal', 'Degradation', f.pct(degradation(health)))}
    ${way(now, '#/countries', 'globe', 'indigo', 'Countries', now ? `${f.flag(now.code)} ${f.country(now.code)}` : '–')}
    ${linkTile('#/software', 'chip', 'purple', 'Software', status.car_versions?.version?.split(' ')[0] || '–')}
    ${tile('clock', 'gray', `${carState(status)[0]} since`, f.since(status.state_since))}
  </div>`
}

let status = null, drawn = ''
const extras = {}

function draw(pane, reachable) {
  const [name, tint, symbol] = reachable ? carState(status) : ['No connection to the server', 'orange', 'warning']
  const markup = `${html`<header class="bar"><div class="title">
      <h1><a class="${api.demo && 'orange'}" href="#/spec">${status.display_name || 'Overview'}${icon('down', 'second')}</a></h1>
      <span class="end"><span class="disc ${tint}" title="${name}">${icon(symbol, '', name)}</span></span>
    </div></header>
    <div class="overview">${batteryCard(status, extras)}${tiles(status, extras)}
      ${status.car_versions?.update_available && html`<p class="banner purple">${icon('downDisc')}Software update available${status.car_versions.update_version && ` (${status.car_versions.update_version})`}</p>`}
    </div>${footer(extras.thisCar)}`}`
  if (markup !== drawn) pane.innerHTML = drawn = markup
}

export async function showOverview(pane) {
  let reachable = true
  try {
    status = await api.status()
  } catch (error) {
    // the cards keep the last answer, and the mark in the corner tells it is an old one
    if (!status) return void (pane.innerHTML = failure(error.message))
    reachable = false
  }
  draw(pane, reachable)
  // the heater changes by the hour, the rest by the year
  const wanted = ['marketingName', 'countries', 'health', 'thisCar'].filter(key => extras[key] == null)
  const answers = await Promise.all([api.heaterNow(), ...wanted.map(key => api[key]().catch(() => null))])
  extras.heater = answers.shift()
  wanted.forEach((key, i) => { extras[key] = answers[i] })
  draw(pane, reachable)
  // a battery cools while the car sleeps, so half an hour is as old as it gets
  const now = Date.now()
  extras.warmth = packTemps(await api.batteryTemps(), now - 18e5, now).flat().at(-1)
  draw(pane, reachable)
}
