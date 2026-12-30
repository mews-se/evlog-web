import { html } from './html.js'
import { number, time, dayTime } from './format.js'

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
  return { step, ticks }
}

const nearest = (list, x) => {
  let lo = 0, hi = list.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid] < x) lo = mid + 1; else hi = mid
  }
  return lo > 0 && x - list[lo - 1] < list[lo] - x ? list[lo - 1] : list[lo]
}

// lines over time in one frame. lines: { points: [{x, y}], tint, area, dashed }.
// range fixes the y axis, otherwise it runs from zero to a round number above the top
export function timeChart(element, { lines, height, range, count = 3, label, onRead }) {
  const xs = [...new Set(lines.flatMap(l => l.points.map(p => p.x)))].sort((a, b) => a - b)
  const from = xs[0], to = xs.at(-1)
  let [low, high] = range ?? [0, Math.max(...lines.flatMap(l => l.points.map(p => p.y)), 1)]
  const { step, ticks } = valueTicks(low, high, count)
  if (!range && ticks.at(-1) < high) ticks.push(high = ticks.at(-1) + step)
  const right = 38, bottom = 20
  let width = 0, mark = null

  const px = x => (x - from) / (to - from || 1) * (width - right)
  const py = y => 6 + (high - y) / (high - low) * (height - bottom - 6)
  const path = points => points.map((p, i) => `${i ? 'L' : 'M'}${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}`).join('')
  const spansDays = to - from > 864e5

  function draw() {
    if (!width) return
    element.innerHTML = html`<svg height="${height}" role="img" aria-label="${label}">
      ${ticks.map(v => html`<line class="grid" x1="0" x2="${width - right + 4}" y1="${py(v)}" y2="${py(v)}"/>
        <text x="${width - right + 9}" y="${py(v) + 4}">${number(v)}</text>`)}
      ${timeTicks(from, to).filter(at => px(at) < width - right - 14).map(at =>
        html`<text x="${px(at)}" y="${height - 3}" text-anchor="${px(at) < 16 ? 'start' : 'middle'}">${spansDays ? dayTime(at) : time(at)}</text>`)}
      ${lines.map(l => html`<g class="${l.tint}">
        ${l.area && html`<path d="${path(l.points)}L${px(l.points.at(-1).x)} ${py(low)}L${px(l.points[0].x)} ${py(low)}z" fill="currentColor" opacity=".17"/>`}
        <path class="curve ${l.dashed && 'dashed'}" d="${path(l.points)}" opacity="${l.dashed ? 0.65 : 1}"/></g>`)}
      <line class="rule ${lines[0].tint}" y1="6" y2="${height - bottom}" opacity=".6"/>
    </svg>`
    place()
  }

  function place() {
    const rule = element.querySelector('.rule')
    if (!rule) return
    rule.style.display = mark == null ? 'none' : ''
    if (mark != null) { rule.setAttribute('x1', px(mark)); rule.setAttribute('x2', px(mark)) }
  }

  const read = event => {
    const x = event.clientX - element.getBoundingClientRect().left
    onRead(nearest(xs, from + x / (width - right) * (to - from)))
  }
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
    const at = mark == null ? 0 : xs.indexOf(nearest(xs, mark)) + move * stride
    onRead(xs[Math.min(xs.length - 1, Math.max(0, at))])
  })

  const observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return
    width = entry.contentRect.width
    draw()
  })
  observer.observe(element)
  return {
    mark(at) { mark = at; place() },
    remove() { observer.disconnect() },
  }
}
