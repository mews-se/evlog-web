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

const outside = html`target="_blank" rel="noopener"`
export const linkTile = (href, name, tint, title, value) => html`<a class="card tile" href="${href}" ${!href.startsWith('#') && outside}>
  <p>${icon(name, tint)}${icon('right', 'third')}</p><dl><dt>${title}</dt><dd class="cut">${value}</dd></dl></a>`

// energy and regen are read against each other, so they share a tile
export const splitTile = (...halves) => html`<div class="card tile split">${halves.map(([name, tint, title, value]) =>
  html`<dl>${icon(name, tint)}<dt class="cut">${title}</dt><dd class="cut">${value}</dd></dl>`)}</div>`

export const failure = message => html`<div class="empty">${icon('warning')}<p>${message}</p></div>`
export const waiting = html`<span class="spin" role="status" aria-label="Loading"></span>`
export const nothing = (name, text) => html`<div class="empty">${icon(name)}<b>${text}</b></div>`

export const chevron = icon('right', 'third')
export const group = (title, body, { note, reading, wide } = {}) => html`<section class="group ${wide && 'wide'}">
  ${title && html`<h2>${title}${reading && html`<span class="num" data-reading="${reading}"></span>`}</h2>`}
  ${body}${note && html`<p class="note">${note}</p>`}</section>`
export const lines = pairs => html`<dl class="card lines">${pairs.filter(Boolean).map(([label, value]) =>
  html`<div><dt>${label}</dt><dd class="num">${value}</dd></div>`)}</dl>`
export const list = rows => html`<div class="card rows plain">${rows}</div>`

export const place = ({ href, title, detail, value, tint }) => html`<${href ? 'a' : 'div'} class="place" ${href && html`href="${href}"`}>
  <span><b class="cut">${title}</b><small class="cut num">${detail}</small></span><strong class="num ${tint}">${value}</strong>${href && chevron}</${href ? 'a' : 'div'}>`
