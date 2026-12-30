import { html, raw } from './html.js'

// drawn for this page on a 24 unit grid. l() is a line drawing, f() a filled one;
// --hole is whatever surface the icon sits on
const l = (d, width = 1.8) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const f = d => `<path d="${d}" fill="currentColor" fill-rule="evenodd"/>`
const hole = (d, width = 2) => `<path d="${d}" fill="none" stroke="var(--hole)" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const disc = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z'
const ring = l('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')
const dot = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor"/>`
const bolt = 'M13.6 2 5 13.4h5.6L9.4 22 19 10h-6.2z'
const boltHole = `<path d="M13 6.2 7.6 13h3.6l-.8 5L16.4 11h-3.9z" fill="var(--hole)"/>`
const car = 'M5.3 10.4 6.7 6a2.6 2.6 0 0 1 2.5-1.8h5.6A2.6 2.6 0 0 1 17.3 6l1.4 4.4a3.4 3.4 0 0 1 2.3 3.2v5.1c0 .8-.6 1.4-1.4 1.4h-.8c-.8 0-1.4-.6-1.4-1.4V18H6.6v.7c0 .8-.6 1.4-1.4 1.4h-.8c-.8 0-1.4-.6-1.4-1.4v-5.1a3.4 3.4 0 0 1 2.3-3.2z'
  + 'M7.5 10h9l-1-3.2a1 1 0 0 0-1-.7h-5a1 1 0 0 0-1 .7z'
  + 'M6.9 12.6a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zM17.1 12.6a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z'
const batteryCase = l('M4.5 7.5h13a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 2 14v-4a2.5 2.5 0 0 1 2.5-2.5z', 1.6) + f('M21.4 10.3c.9.3 1.4 1 1.4 1.7s-.5 1.4-1.4 1.7z')
const wave = x => l(`M${x} 20.5c-2.2-2.6 2.2-4.6 0-7.2s2.2-4 0-6.6`) + l(`M${x - 1.7} 5.4 ${x} 3.5l1.7 1.9`)
const gauge = (x, y) => ring + l(`M12 12 ${x} ${y}`, 2) + dot(12, 12, 1.7)
  + [[6.6, 12], [8.2, 8.2], [12, 6.6], [15.8, 8.2], [17.4, 12]].filter(([a, b]) => Math.hypot(a - x, b - y) > 2.6).map(([a, b]) => dot(a, b, 0.9)).join('')
const blade = f('M12 12C9.2 9.8 8.8 3 12.6 2.6c3.4-.3 4 4.6.6 8z')
const blades = [0, 90, 180, 270].map(a => `<g transform="rotate(${a} 12 12)">${blade}</g>`).join('')
const thermometer = l('M8 5a2.2 2.2 0 0 1 4.4 0v8.2a4.3 4.3 0 1 1-4.4 0z') + dot(10.2, 16.8, 2.3) + l('M10.2 16V8.5', 1.5)

const icons = {
  lock: f('M5 12.2C5 11 6 10 7.2 10h9.6c1.2 0 2.2 1 2.2 2.2v6.6c0 1.2-1 2.2-2.2 2.2H7.2A2.2 2.2 0 0 1 5 18.8z') + l('M8 10V7a4 4 0 0 1 8 0v3', 2),
  unlock: f('M5 12.2C5 11 6 10 7.2 10h9.6c1.2 0 2.2 1 2.2 2.2v6.6c0 1.2-1 2.2-2.2 2.2H7.2A2.2 2.2 0 0 1 5 18.8z') + l('M8 10V6.5a4 4 0 0 1 7.8-1.3', 2),
  pin: dot(12, 5.5, 3.5) + l('M12 9v8') + l('M8.3 14.5C5.2 15 3 16.2 3 17.7 3 19.6 7 21 12 21s9-1.4 9-3.3c0-1.5-2.2-2.7-5.3-3.2'),
  thermometer: thermometer + l('M16.5 5H20M16.5 8.5h2.2M16.5 12H20', 1.5),
  tyre: l('M7 3C3.4 7.3 3.6 13.4 6.5 16.5h11C20.4 13.4 20.6 7.3 17 3') + l('M7 17v3M10.3 17v3M13.7 17v3M17 17v3'),
  health: f('M5 7h12a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3zM21.2 10.2c1 .3 1.6 1 1.6 1.8s-.6 1.5-1.6 1.8z') + '<path d="m12.3 8.2-4.6 4.5h3l-1 3.2 4.6-4.6h-3z" fill="var(--hole)"/>',
  battery: batteryCase + f('M5 9.5h8.5v5H5a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z'),
  batteryLow: batteryCase + f('M5 9.5h1.4v5H5a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z'),
  heart: f('M12 20.5C6 16.3 3 13 3 9.2A4.7 4.7 0 0 1 7.7 4.5c1.8 0 3.4 1 4.3 2.6.9-1.6 2.5-2.6 4.3-2.6A4.7 4.7 0 0 1 21 9.2c0 3.8-3 7.1-9 11.3z'),
  fall: l('M6 6l12 12M9 18h9V9', 2.2),
  map: l('M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20zM9 4v13.5M15 6.5V20', 1.7),
  globe: ring + l('M12 3c-5 5.5-5 12.5 0 18M12 3c5 5.5 5 12.5 0 18M3.6 9h16.8M3.6 15h16.8', 1.5),
  chip: l('M8 5.5h8A2.5 2.5 0 0 1 18.5 8v8a2.5 2.5 0 0 1-2.5 2.5H8A2.5 2.5 0 0 1 5.5 16V8A2.5 2.5 0 0 1 8 5.5zM9.5 9.5h5v5h-5z') + l('M9 5.5V2.7M12 5.5V2.7M15 5.5V2.7M9 21.3v-2.8M12 21.3v-2.8M15 21.3v-2.8M5.5 9H2.7M5.5 12H2.7M5.5 15H2.7M21.3 9h-2.8M21.3 12h-2.8M21.3 15h-2.8', 1.5),
  clock: f(disc) + hole('M12 6.5V12H8'),
  bolt: f(bolt),
  boltCheck: l('M12.5 3.5 5 13h5l-1 7M12.5 3.5 12 9.5h4.5', 1.7) + dot(17, 17, 5) + hole('m14.8 17.2 1.6 1.6 2.8-3.4', 1.6),
  boltClock: l('M12.5 3.5 5 13h5l-1 7M12.5 3.5 12 9.5h4.5', 1.7) + dot(17, 17, 5) + hole('M17 14.3V17h-1.9', 1.5),
  boltSlash: f(bolt) + hole('M4.5 4.5 20.5 20.5', 4.5) + l('M4.5 4.5 20.5 20.5', 1.7),
  parts: f('M22 8.5 13.5 10l-3-2.5L2 15.5 10.5 14l3 2.5z'),
  plug: f('M13.5 6.5v11H10A5.5 5.5 0 0 1 4.6 13H1.8a1 1 0 0 1 0-2h2.8A5.5 5.5 0 0 1 10 6.5z') + l('M14 9.5h6.5M14 14.5h6.5', 2),
  sentry: ring + dot(12, 12, 6),
  fan: `<g class="blades">${blades}</g>` + '<circle cx="12" cy="12" r="1.5" fill="var(--hole)"/>',
  heat: wave(5.5) + wave(12) + wave(18.5),
  paw: f('M12 11.5c-3 0-5.5 3-5.5 5.5 0 1.8 1.3 2.7 2.8 2.7 1 0 1.7-.5 2.7-.5s1.7.5 2.7.5c1.5 0 2.8-.9 2.8-2.7 0-2.5-2.5-5.5-5.5-5.5z') + dot(5.2, 11, 2) + dot(9.2, 6.5, 2.2) + dot(14.8, 6.5, 2.2) + dot(18.8, 11, 2),
  snowflake: [0, 60, 120].map(a => `<g transform="rotate(${a} 12 12)">${l('M12 2.5v19M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5', 1.6)}</g>`).join(''),
  person: dot(12, 7.5, 4.2) + f('M4 20.5c0-4.3 3.6-7 8-7s8 2.7 8 7z'),
  window: l('M5 4h14v16H5zM5 11h14') + l('M12 14v3.5M10.5 16l1.5 1.5 1.5-1.5', 1.4),
  door: l('M9.5 4h5l2 5v7.5a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3V9zM7.5 10 3 7.5'),
  gift: f('M3 7.5h8.2v4H3zM12.8 7.5H21v4h-8.2zM4.5 13h6.7v8H6a1.5 1.5 0 0 1-1.5-1.5zM12.8 13h6.7v6.5A1.5 1.5 0 0 1 18 21h-5.2z') + l('M12 7C8 7 7 5.5 7 4.5S8 3 9 3c1.8 0 3 2.5 3 4zM12 7c4 0 5-1.5 5-2.5S16 3 15 3c-1.8 0-3 2.5-3 4z', 1.5),
  warning: f('M5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3z') + hole('M12 7.5V13M12 16.6v.1', 2.3),
  car: f(car),
  carBolt: `<g transform="translate(0 3.5) scale(.86)">${f(car)}</g>` + `<g transform="translate(13.5 -.5) scale(.46)">${f(bolt)}</g>`,
  moon: f('M20.5 14.5A9 9 0 0 1 9.5 3.5a9 9 0 1 0 11 11z') + l('M15 4h5l-5 5.5h5', 1.5),
  wheel: ring + dot(12, 12, 2.3) + l('M3.5 11.5 10 12M20.5 11.5 14 12M12 14v7'),
  question: ring + l('M9.5 9.5a2.5 2.5 0 1 1 3.7 2.2c-.8.4-1.2 1-1.2 1.9M12 17v.1'),
  gauge: gauge(12, 7),
  gaugeHigh: gauge(15.6, 8.4),
  gaugeFull: gauge(17, 12),
  timeline: l('M8 9.5V6.5a2.5 2.5 0 0 1 2.5-2.5h8A2.5 2.5 0 0 1 21 6.5v3M8 14.5v3a2.5 2.5 0 0 0 2.5 2.5h8a2.5 2.5 0 0 0 2.5-2.5v-3M5 12h17') + [5, 8.5, 12, 15.5, 19].map(y => dot(3.2, y, 1.1)).join(''),
  road: l('M7.5 4 3 20M16.5 4 21 20') + l('M12 4v2.5M12 10.5v3M12 17.5V20'),
  carDisc: f(disc) + `<g transform="translate(5.3 5) scale(.56)" color="var(--hole)">${f(car)}</g>`,
  boltDisc: f(disc) + boltHole,
  parkDisc: f(disc) + hole('M9.7 17V7h3.2a3 3 0 0 1 0 6H9.7', 2),
  questionDisc: f(disc) + hole('M9.5 9.5a2.5 2.5 0 1 1 3.7 2.2c-.8.4-1.2 1-1.2 1.9M12 17v.1'),
  downDisc: f(disc) + hole('M12 7v9.5M8 12.8l4 4 4-4'),
  checkDisc: f(disc) + hole('m7.8 12.4 2.9 2.9 5.5-6.2'),
  calendar: l('M6 5h12a2.5 2.5 0 0 1 2.5 2.5v10A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5v-10A2.5 2.5 0 0 1 6 5zM3.5 9h17') + [8, 12, 16].flatMap(x => [dot(x, 12.8, 1), dot(x, 16.3, 1)]).join(''),
  updown: l('m8 9 4-4 4 4M8 15l4 4 4-4', 2),
  link: l('M11 5H7a2.5 2.5 0 0 0-2.5 2.5V17A2.5 2.5 0 0 0 7 19.5h9.5A2.5 2.5 0 0 0 19 17v-4M14 4h6v6M20 4l-8.5 8.5'),
  right: l('m9 5 7 7-7 7', 2.3),
  left: l('m15 5-7 7 7 7', 2.3),
  up: l('m5 15 7-7 7 7', 2.3),
  down: l('m5 9 7 7 7-7', 2.3),
  route: l('M7 5h5a3 3 0 0 1 3 3v8a3 3 0 0 0 2 2.8') + l('M4.5 2.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM19.3 17a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z', 1.6),
  regen: l('M4 4.5V10h5.5M4.5 10A8.2 8.2 0 1 1 4 14.5', 2),
  leaf: f('M20.5 3.5C10 3.5 4 8 4 14.5c0 1.3.3 2.5.8 3.5C7 13.5 10.5 11 15 9.5c-4 2.3-7.3 5.3-9 10.2C15 22.5 21.5 15.5 20.5 3.5z') + l('M5.5 17.5 3.5 21'),
  cycle: l('M4 11a8.2 8.2 0 0 1 14.5-4M20 13a8.2 8.2 0 0 1-14.5 4') + l('M19 3v4.5h-4.5M5 21v-4.5h4.5'),
  banknote: l('M3.5 6h17A1.5 1.5 0 0 1 22 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 16.5v-9A1.5 1.5 0 0 1 3.5 6zM12 9.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z', 1.6) + dot(5.7, 12, 1) + dot(18.3, 12, 1),
  pause: ring + l('M10 9v6M14 9v6', 2),
  check: ring + l('m8 12.3 2.8 2.8L16 9.3', 2),
  bars: f('M4.2 13h2.6c.7 0 1.2.5 1.2 1.2v4.6c0 .7-.5 1.2-1.2 1.2H4.2c-.7 0-1.2-.5-1.2-1.2v-4.6c0-.7.5-1.2 1.2-1.2zM10.7 8.5h2.6c.7 0 1.2.5 1.2 1.2v9.1c0 .7-.5 1.2-1.2 1.2h-2.6c-.7 0-1.2-.5-1.2-1.2V9.7c0-.7.5-1.2 1.2-1.2zM17.2 4h2.6c.7 0 1.2.5 1.2 1.2v13.6c0 .7-.5 1.2-1.2 1.2h-2.6c-.7 0-1.2-.5-1.2-1.2V5.2c0-.7.5-1.2 1.2-1.2z'),
  trophy: l('M7.5 3.5h9v5.8a4.5 4.5 0 0 1-9 0zM7.5 5H4v1.8a3.6 3.6 0 0 0 3.8 3.6M16.5 5H20v1.8a3.6 3.6 0 0 1-3.8 3.6M12 13.8v3.4M8.5 20.5h7M9.7 20.4a2.3 3.2 0 0 1 4.6 0', 1.7),
  flag: f('M6 3.5h12.5L16 8l2.5 4.5H7.5V21a.9.9 0 0 1-1.8 0V4z'),
  checkers: l('M6 21V4h12v9H6', 1.7) + f('M6 4h4v3H6zM14 4h4v3h-4zM10 7h4v3h-4zM6 10h4v3H6zM14 10h4v3h-4z'),
}

export const icon = (name, tint = '', label) => html`<svg class="icon ${tint}" viewBox="0 0 24 24" ${
  label ? html`role="img" aria-label="${label}"` : html`aria-hidden="true"`}>${raw(icons[name])}</svg>`
