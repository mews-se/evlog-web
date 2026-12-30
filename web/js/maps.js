import { html } from './html.js'
import { icon } from './icons.js'
import { nothing } from './parts.js'
import { tileMap } from './map.js'
import { split, circle, distance } from './tracks.js'
import { startOf, step, isoDay, fromIsoDay } from './calendar.js'
import * as api from './api.js'
import * as f from './format.js'

// the two pages that are all map: how far the car gets and where it has been

const position = status => {
  const { latitude, longitude } = status.car_geodata ?? {}
  return latitude != null && longitude != null ? [latitude, longitude] : null
}

export async function range() {
  const [status, factor] = await Promise.all([api.status(), api.detour()])
  const here = position(status), km = status.battery_details?.rated_battery_range
  if (!here || !(km > 0)) return { title: 'Range', markup: nothing('map', 'No position yet') }

  const detour = factor ?? 1.4, realistic = km / Math.max(detour, 1)
  const legend = (kind, value, title) => html`<div><i class="${kind}"></i><p><b class="num">${f.distance(value, 0)}</b><small>${title}</small></p></div>`
  return {
    title: 'Range', full: true,
    markup: html`<div class="map" role="region" aria-label="Map of how far the charge takes you"></div>
      <div class="reach"><div class="rings">${legend('solid', realistic, 'Realistic reach')}${legend('dashed', km, 'Straight line')}</div>
        <p id="within"></p>
        <p>Roads are not straight. ${factor ? 'Your own drives cover' : 'Most drives cover about'} ${f.number(detour, 2)} km of road per kilometre in a straight line, so the filled circle is the honest one.</p></div>`,
    start(sheet) {
      const map = tileMap(sheet.querySelector('.map'), {
        free: true, here,
        rings: [{ points: circle(here, km), tint: 'green', dashed: true }, { points: circle(here, realistic), tint: 'green' }],
      })
      // a map without them is a map all the same
      api.superchargers().then(all => {
        const inside = all.map(([label, lat, lon]) => ({ label, lat, lon, away: distance(here, [lat, lon]) })).filter(s => s.away <= km)
        if (!inside.length || !sheet.isConnected) return
        map.posts(inside.map(s => ({ ...s, small: true, tint: s.away <= realistic ? 'red' : 'gray', icon: icon('bolt') })))
        sheet.querySelector('#within').innerHTML = html`${inside.filter(s => s.away <= realistic).length} of ${inside.length} Superchargers are within realistic reach.
          Data from <a href="https://supercharge.info" target="_blank" rel="noopener">supercharge.info</a>`
      }).catch(() => {})
      return [map]
    },
  }
}

const periods = { off: 'Off', week: '7 days', month: '30 days', quarter: '90 days', year: 'This year', all: 'All', span: 'Custom range…' }

export async function visited() {
  const here = position(await api.status().catch(() => ({})))
  const today = startOf('day', Date.now())
  const span = [step('day', today, -30), today]
  const field = (title, at) => html`<label>${title}<input type="date" value="${isoDay(at)}" max="${isoDay(today)}"></label>`
  return {
    title: 'Visited', full: true,
    markup: html`<div class="period"><label>${icon('calendar')}<select aria-label="Period">
        ${Object.entries(periods).map(([key, title]) => html`<option value="${key}">${title}</option>`)}</select>${icon('updown')}</label>
        <span class="dates" hidden>${field('From', span[0])}${field('To', span[1])}</span></div>
      <div class="map" role="region" aria-label="Map of where the car has been"></div>`,
    start(sheet) {
      const map = tileMap(sheet.querySelector('.map'), { free: true, here, zoom: 15 })
      const word = document.createElement('p')
      word.className = 'word'
      word.hidden = true
      sheet.querySelector('.map').append(word)
      const say = text => { word.hidden = !text; word.textContent = text }

      let run = null
      // the tracks are off to begin with, the map should first of all show where the car is
      async function draw(period) {
        const now = Date.now(), mine = run = Symbol()
        const reach = {
          week: [now - 7 * 864e5, now], month: [now - 30 * 864e5, now], quarter: [now - 90 * 864e5, now],
          year: [startOf('year', now), now], all: [0, now], span: [span[0], step('day', span[1], 1)],
        }[period]
        if (!reach) {
          say('')
          return map.tracks([])
        }
        say('Loading tracks…')
        let lines = [], text = 'No tracks in this period.'
        try {
          lines = split(await api.tracks(...reach))
        } catch (error) {
          text = error.message
        }
        if (mine !== run) return
        map.tracks(lines)
        say(lines.length ? '' : text)
      }

      const select = sheet.querySelector('select'), dates = sheet.querySelector('.dates')
      const inputs = [...dates.querySelectorAll('input')]
      select.addEventListener('change', () => {
        dates.hidden = select.value !== 'span'
        draw(select.value)
      })
      dates.addEventListener('change', e => {
        const [from, to] = inputs.map(input => fromIsoDay(input.value))
        if (from == null || to == null) return
        // whichever was moved past the other takes it along
        const moved = e.target === inputs[0] ? from : to
        span.splice(0, 2, ...(from <= to ? [from, to] : [moved, moved]))
        inputs.forEach((input, i) => { input.value = isoDay(span[i]) })
        draw('span')
      })
      return [map, { remove() { run = null } }]
    },
  }
}
