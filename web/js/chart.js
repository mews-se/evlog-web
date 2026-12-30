import { html } from './html.js'
import { number, time, dayTime, distance, monthTick } from './format.js'
import { startOf, step } from './calendar.js'

const steps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].map(m => m * 6e4)

function timeTicks(from, to) {
  const step = steps.find(s => (to - from) / s <= 5) ?? steps.at(-1)
  // counted from local midnight, or the six-hour steps land on odd hours
  const zero = new Date(from).setHours(0, 0, 0, 0)
  const ticks = []
  for (let at = zero + Math.ceil((from - zero) / step) * step; at <= to; at += step) ticks.push(at)
  return ticks
}

function valueTicks(low, high, count) {
  const rough = (high - low) / count
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map(m => m * size).find(s => s >= rough)
  const ticks = []
  for (let v = Math.ceil(low / step) * step; v <= high + step / 1e6; v += step) ticks.push(v)
  // steps of two and a half would read 75, 78, 80 without their decimal
  return { step, ticks, write: value => number(value, step % 1 ? 1 : 0) }
}

const nearest = (list, x) => {
  let lo = 0, hi = list.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid] < x) lo = mid + 1; else hi = mid
  }
  return lo > 0 && x - list[lo - 1] < list[lo] - x ? list[lo - 1] : list[lo]
}

// pointer and arrow keys pick the nearest of the given x values
function listen(element, { xs, at, marked, onRead }) {
  const read = event => onRead(nearest(xs, at(event.clientX - element.getBoundingClientRect().left)))
  element.addEventListener('pointerdown', read)
  element.addEventListener('pointermove', read)
  // a mouse that leaves takes its reading along, a lifted finger leaves it standing
  element.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') onRead(null) })
  element.tabIndex = 0
  element.addEventListener('keydown', e => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!move) return
    e.preventDefault()
    e.stopPropagation()
    const stride = Math.max(1, Math.round(xs.length / 60))
    const from = marked() == null ? 0 : xs.indexOf(nearest(xs, marked())) + move * stride
    onRead(xs[Math.min(xs.length - 1, Math.max(0, from))])
  })
}

function watchWidth(element, draw) {
  let width = 0
  const observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return
    draw(width = entry.contentRect.width)
  })
  observer.observe(element)
  return observer
}

// hours and minutes along the bottom, or weekdays when it goes on for longer than one
const clock = (from, to) => timeTicks(from, to).map(at => [at, to - from > 864e5 ? dayTime(at) : time(at)])

// lines in one frame, over time unless along says something else.
// lines: { points: [{x, y}], tint, area, dashed, dots }, and a point with a low as well is
// a band. range fixes the y axis, otherwise it runs from zero to a round number above the
// top, and span the x axis. rule is [value, name] of a level to compare with
export function lineChart(element, { lines, height, range, span, along = clock, count = 3, format, unit, rule, label, onRead }) {
  const xs = [...new Set(lines.flatMap(l => l.points.map(p => p.x)))].sort((a, b) => a - b)
  const [from, to] = span ?? [xs[0], xs.at(-1)]
  let [low, high] = range ?? [0, Math.max(...lines.flatMap(l => l.points.map(p => p.y)), 1)]
  const { step: size, ticks, write } = valueTicks(low, high, count)
  if (!range && ticks.at(-1) < high) ticks.push(high = ticks.at(-1) + size)
  const right = 38, top = unit ? 22 : 6, bottom = 20
  let width = 0, mark = null

  const px = x => (x - from) / (to - from || 1) * (width - right)
  const py = y => top + (high - y) / (high - low) * (height - bottom - top)
  const path = (points, key = 'y') => points.map((p, i) => `${i ? 'L' : 'M'}${px(p.x).toFixed(1)} ${py(p[key]).toFixed(1)}`).join('')

  const shape = ({ points, tint, area, dashed, dots }) => {
    if (dots) return html`<path class="dots ${tint}" d="${points.map(p => `M${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}h0`).join('')}"/>`
    const band = points[0].low != null
    const floor = band ? path([...points].reverse(), 'low').replace('M', 'L') : `L${px(points.at(-1).x)} ${py(low)}L${px(points[0].x)} ${py(low)}`
    return html`<g class="${tint}">
      ${(area || band) && html`<path d="${path(points)}${floor}z" fill="currentColor" opacity="${band ? 0.3 : 0.17}"/>`}
      ${band && html`<path class="curve thin" d="${path(points, 'low')}"/>`}
      <path class="curve ${dashed && 'dashed'} ${band && 'thin'}" d="${path(points)}" opacity="${dashed ? 0.65 : 1}"/></g>`
  }

  function draw() {
    if (!width) return
    element.innerHTML = html`<svg height="${height}" role="img" aria-label="${label}">
      ${unit && html`<text x="${width}" y="10" text-anchor="end">${unit}</text>`}
      ${ticks.map(v => html`<line class="grid" x1="0" x2="${width - right + 4}" y1="${py(v)}" y2="${py(v)}"/>
        <text x="${width - right + 9}" y="${py(v) + 4}">${(format ?? write)(v)}</text>`)}
      ${along(from, to, width).filter(([at]) => px(at) < width - right - 14).map(([at, text]) =>
        html`<text x="${px(at)}" y="${height - 3}" text-anchor="${px(at) < 16 ? 'start' : 'middle'}">${text}</text>`)}
      ${lines.map(shape)}
      ${rule && html`<line class="level" x1="0" x2="${width - right}" y1="${py(rule[0])}" y2="${py(rule[0])}"/><text class="over" x="0" y="${py(rule[0]) - 6}">${rule[1]}</text>`}
      <line class="rule ${lines[0].tint}" y1="${top}" y2="${height - bottom}" opacity=".6"/>
    </svg>`
    place()
  }

  function place() {
    const line = element.querySelector('.rule')
    if (!line) return
    line.style.display = mark == null ? 'none' : ''
    if (mark != null) { line.setAttribute('x1', px(mark)); line.setAttribute('x2', px(mark)) }
  }

  listen(element, { xs, at: x => from + x / (width - right) * (to - from), marked: () => mark, onRead })
  const observer = watchWidth(element, value => { width = value; draw() })
  return {
    mark(at) { mark = at; place() },
    remove() { observer.disconnect() },
  }
}

// along a mileage
export const distanceTicks = (from, to, width) =>
  valueTicks(from, to, Math.max(2, Math.floor(width / 90))).ticks.map(at => [at, distance(at, 0)])

// along months or years, with as many of them as there is room for
export function monthTicks(from, to, width) {
  const months = (to - from) / 2.63e9, room = Math.max(3, Math.floor(width / 70))
  const every = [1, 2, 3, 6, 12, 24].find(n => months / n < room + 1) ?? 48
  const ticks = []
  for (let at = startOf('year', from); at <= to; at = step('month', at, every)) if (at >= from) ticks.push([at, monthTick(at)])
  return ticks
}

// groups along a number line. with a rule each is a pill floating at its value, so the
// axis follows the data. without one they are columns standing on zero
export function bandChart(element, { bands, value, color, rule, tick, unit, label, height, onRead }) {
  const from = bands[0].from, to = bands.at(-1).to
  const values = bands.map(value)
  const right = 38, top = 22, bottom = 20
  let low = 0, high = Math.max(...values), ticks, write
  if (rule) {
    // a hair above or below a line reads as on it, so the ends get some air
    low = Math.floor(Math.min(...values, rule[0]) / 50) * 50
    high = Math.ceil(Math.max(...values, rule[0]) / 50) * 50
    if (Math.min(...values, rule[0]) - low < 10) low = Math.max(0, low - 25)
    if (high - Math.max(...values, rule[0]) < 10) high += 25
    ;({ ticks, write } = valueTicks(low, high, Math.round((high - low) / 25)))
  } else {
    let size
    ;({ ticks, write, step: size } = valueTicks(0, high, 3))
    if (ticks.at(-1) < high) ticks.push(high = ticks.at(-1) + size)
  }
  let width = 0, mark = null

  const px = x => (x - from) / (to - from) * (width - right)
  const py = y => top + (high - y) / (high - low) * (height - bottom - top)

  const shape = (b, i) => {
    const gap = (b.to - b.from) * 0.06, x = px(b.from + gap), w = px(b.to - gap) - x, y = py(values[i])
    return rule
      ? html`<rect data-band="${i}" x="${x}" y="${y - 8}" width="${w}" height="16" rx="${Math.min(8, w / 2)}" fill="${color(b)}"/>`
      : html`<rect data-band="${i}" x="${x}" y="${y}" width="${w}" height="${Math.max(0, py(0) - y)}" rx="2" fill="${color?.(b) ?? 'currentColor'}" fill-opacity=".62"/>`
  }

  function draw() {
    const count = Math.min(8, Math.max(2, Math.floor(width / 60)))
    const along = valueTicks(from, to, count).ticks.filter(at => Number.isInteger(at) && tick(at) !== '')
    element.innerHTML = html`<svg height="${height}" role="img" aria-label="${label}">
      <text x="${width}" y="10" text-anchor="end">${unit}</text>
      ${ticks.map(v => html`<line class="grid" x1="0" x2="${width - right + 4}" y1="${py(v)}" y2="${py(v)}"/><text x="${width - right + 9}" y="${py(v) + 4}">${write(v)}</text>`)}
      ${along.map(at => html`<line class="grid dotted" x1="${px(at)}" x2="${px(at)}" y1="${top}" y2="${height - bottom}"/>
        <text x="${px(at)}" y="${height - 3}" text-anchor="${px(at) < 12 ? 'start' : px(at) > width - right - 12 ? 'end' : 'middle'}">${tick(at)}</text>`)}
      ${bands.map(shape)}
      ${rule && html`<line class="level" x1="0" x2="${width - right}" y1="${py(rule[0])}" y2="${py(rule[0])}"/><text class="over" x="0" y="${py(rule[0]) - 6}">${rule[1]}</text>`}
    </svg>`
    fade()
  }

  function fade() {
    for (const rect of element.querySelectorAll('[data-band]')) rect.style.opacity = mark == null || bands[rect.dataset.band] === mark ? 1 : 0.35
  }

  const middle = b => (b.from + b.to) / 2
  listen(element, {
    xs: bands.map(middle), at: x => from + x / (width - right) * (to - from), marked: () => mark && middle(mark),
    onRead: x => onRead(bands.find(b => middle(b) === x) ?? null),
  })
  const observer = watchWidth(element, value => { width = value; draw() })
  return {
    mark(band) { mark = band; fade() },
    remove() { observer.disconnect() },
  }
}
