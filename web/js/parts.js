import { html } from './html.js'
import { icon } from './icons.js'

// TeslaMate's scale: 100 % is rated consumption, higher is better. rounded as the
// display does, otherwise a printed "90 %" comes out yellow
export function efficiencyTint(percent) {
  if (percent == null) return 'second'
  const shown = Math.round(percent)
  return shown >= 90 ? 'green' : shown >= 71 ? 'yellow' : 'red'
}

export const tile = (name, tint, title, value, valueTint = '') => html`<dl class="card tile">
  ${icon(name, tint)}<dt>${title}</dt><dd class="cut ${valueTint}">${value}</dd></dl>`

export const linkTile = (href, name, tint, title, value) => html`<a class="card tile" href="${href}" target="_blank" rel="noopener">
  <p>${icon(name, tint)}${icon('right', 'third')}</p><dl><dt>${title}</dt><dd class="cut">${value}</dd></dl></a>`

// energy and regen are read against each other, so they share a tile
export const splitTile = (...halves) => html`<div class="card tile split">${halves.map(([name, tint, title, value]) =>
  html`<dl>${icon(name, tint)}<dt class="cut">${title}</dt><dd class="cut">${value}</dd></dl>`)}</div>`

export const failure = message => html`<div class="empty">${icon('warning')}<p>${message}</p></div>`
