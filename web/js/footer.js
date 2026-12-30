import { html } from './html.js'
import * as api from './api.js'
import * as f from './format.js'
import { fromIsoDay } from './calendar.js'

// below the overview: the way to the server's own pages, to the app, and to those
// whose data this is

const links = (title, rows) => {
  const known = rows.filter(row => row[0])
  return known.length > 0 && html`<section><h2>${title}</h2>${known.map(([href, name, what]) =>
    html`<a href="${href}" target="_blank" rel="noopener"><b>${name}</b><small>${what}</small></a>`)}</section>`
}

export function footer(car) {
  const since = fromIsoDay(car?.teslamate_details?.inserted_at?.slice(0, 10))
  const { total_drives: drives, total_charges: charges } = car?.teslamate_stats ?? {}
  return html`<footer>
    <section class="about"><img src="icon.png" alt="" width="44" height="44"><div><b>EVLog for the web</b>
      ${since != null && html`<small class="num">Logging since ${f.date(since)}</small>`}
      ${drives != null && charges != null && html`<small class="num">${f.number(drives)} drives · ${f.number(charges)} charges</small>`}</div></section>
    ${links('Your server', [
      [api.teslamate, 'TeslaMate', 'Settings, geo-fences and costs'],
      [api.grafana, 'Grafana', 'All the dashboards'],
    ])}
    ${links('EVLog', [
      ['https://apps.apple.com/app/evlog/id6802532911', 'iPhone app', 'On the App Store'],
      ['https://github.com/mews-se/evlog-web', 'Source code', 'On GitHub, MIT license'],
    ])}
    ${links('Data from', [
      ['https://github.com/teslamate-org/teslamate', 'TeslaMate', 'Drives, charges and the car'],
      [api.withTessie && 'https://tessie.com', 'Tessie', 'Costs and battery temperature'],
      ['https://www.openstreetmap.org/copyright', 'OpenStreetMap', 'Maps'],
      ['https://supercharge.info', 'supercharge.info', 'Superchargers'],
      ['https://www.notateslaapp.com', 'notateslaapp.com', 'Release notes'],
    ])}
    <p>An unofficial community tool, not affiliated with, endorsed by, or supported by the TeslaMate project or Tesla.</p>
  </footer>`
}
