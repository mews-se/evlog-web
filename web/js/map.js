import { html } from './html.js'

const tile = 256
const minZoom = 3, maxZoom = 18
const project = (lat, lon, zoom) => {
  const size = tile * 2 ** zoom, s = Math.sin(lat * Math.PI / 180)
  return [(lon + 180) / 360 * size, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size]
}

// a small slippy map on OpenStreetMap's tiles: drag, pinch and buttons. the wheel only
// zooms with ctrl or cmd held, otherwise it would swallow the page's own scrolling.
// posts: { lat, lon, tint, icon, label }
export function tileMap(element, { track = [], posts = [], zoom: fixed }) {
  element.innerHTML = html`<div class="tiles-layer"></div>
    <svg class="track" aria-hidden="true"><path class="path"/></svg>
    ${posts.map(p => html`<div class="post fill-${p.tint}">${p.icon}<span>${p.label}</span></div>`)}
    <div class="here" hidden></div>
    <div class="zoom"><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">−</button></div>
    <a class="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>`
  const layer = element.querySelector('.tiles-layer'), svg = element.querySelector('.track'), path = svg.firstElementChild
  const marks = [...element.querySelectorAll('.post')], here = element.querySelector('.here')
  const images = new Map()
  const everything = [...track, ...posts.map(p => [p.lat, p.lon])]
  let width = 0, height = 0, zoom = null, center = null, drawn = null, spot = null

  function fit() {
    const boxAt = z => {
      const points = everything.map(([lat, lon]) => project(lat, lon, z))
      const xs = points.map(p => p[0]), ys = points.map(p => p[1])
      const min = f => f.reduce((a, b) => Math.min(a, b)), max = f => f.reduce((a, b) => Math.max(a, b))
      return [min(xs), min(ys), max(xs), max(ys)]
    }
    zoom = fixed ?? maxZoom - 1
    if (fixed == null) {
      const [x0, y0, x1, y1] = boxAt(0)
      // room for a post and its name at either end
      zoom = Math.floor(Math.log2(Math.min((width - 60) / (x1 - x0 || 1e-9), (height - 90) / (y1 - y0 || 1e-9))))
      zoom = Math.min(16, Math.max(minZoom, zoom))
    }
    const [x0, y0, x1, y1] = boxAt(zoom)
    center = [(x0 + x1) / 2, (y0 + y1) / 2]
  }

  function draw() {
    if (!width) return
    const left = Math.round(center[0] - width / 2), top = Math.round(center[1] - height / 2)
    const wanted = new Set()
    const count = 2 ** zoom
    for (let y = Math.floor(top / tile); y * tile < top + height; y++) {
      if (y < 0 || y >= count) continue
      for (let x = Math.floor(left / tile); x * tile < left + width; x++) {
        const key = `${zoom}/${(x % count + count) % count}/${y}`
        const id = `${key}@${x}`
        wanted.add(id)
        if (!images.has(id)) {
          const image = new Image(tile, tile)
          image.alt = ''
          image.draggable = false
          image.src = `https://tile.openstreetmap.org/${key}.png`
          layer.append(image)
          images.set(id, image)
        }
        images.get(id).style.transform = `translate(${x * tile - left}px, ${y * tile - top}px)`
      }
    }
    for (const [id, image] of images) if (!wanted.has(id)) { image.remove(); images.delete(id) }

    if (drawn !== zoom) {
      // relative to the first point, world coordinates at street level lose their decimals
      const origin = track.length ? project(...track[0], zoom) : [0, 0]
      // a long drive logs four points a second, most of them closer than a pixel apart
      let line = '', last = null
      track.forEach((p, i) => {
        const [x, y] = project(...p, zoom)
        if (last && i < track.length - 1 && Math.hypot(x - last[0], y - last[1]) < 1.5) return
        line += `${last ? 'L' : 'M'}${(x - origin[0]).toFixed(1)} ${(y - origin[1]).toFixed(1)}`
        last = [x, y]
      })
      path.setAttribute('d', line)
      svg.dataset.x = origin[0]
      svg.dataset.y = origin[1]
      drawn = zoom
    }
    svg.style.transform = `translate(${svg.dataset.x - left}px, ${svg.dataset.y - top}px)`
    const put = (node, lat, lon) => {
      const [x, y] = project(lat, lon, zoom)
      node.style.transform = `translate(${x - left}px, ${y - top}px)`
    }
    posts.forEach((p, i) => put(marks[i], p.lat, p.lon))
    here.hidden = !spot
    if (spot) put(here, ...spot)
  }

  let waiting = false
  function redraw() {
    if (waiting) return
    waiting = true
    requestAnimationFrame(() => { waiting = false; draw() })
  }

  // keeps the place under (x, y) where it is
  function zoomTo(next, x = width / 2, y = height / 2) {
    next = Math.min(maxZoom, Math.max(minZoom, next))
    if (next === zoom) return
    const scale = 2 ** (next - zoom)
    center = [(center[0] + x - width / 2) * scale - x + width / 2, (center[1] + y - height / 2) * scale - y + height / 2]
    zoom = next
    redraw()
  }

  const fingers = new Map()
  let spread = null
  const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) }
  element.addEventListener('pointerdown', e => {
    if (e.target.closest('button, a')) return
    element.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    spread = fingers.size === 2 ? gap() : null
  })
  element.addEventListener('pointermove', e => {
    const old = fingers.get(e.pointerId)
    if (!old) return
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    center = [center[0] - (e.clientX - old[0]) / fingers.size, center[1] - (e.clientY - old[1]) / fingers.size]
    if (fingers.size === 2) {
      const now = gap(), box = element.getBoundingClientRect()
      const [a, b] = [...fingers.values()]
      const step = now > spread * 1.5 ? 1 : now < spread / 1.5 ? -1 : 0
      if (step) { spread = now; zoomTo(zoom + step, (a[0] + b[0]) / 2 - box.left, (a[1] + b[1]) / 2 - box.top) }
    }
    redraw()
  })
  for (const type of ['pointerup', 'pointercancel']) element.addEventListener(type, e => fingers.delete(e.pointerId))
  let turned = 0
  element.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    turned += e.deltaY
    if (Math.abs(turned) < 40) return
    const box = element.getBoundingClientRect()
    zoomTo(zoom - Math.sign(turned), e.clientX - box.left, e.clientY - box.top)
    turned = 0
  }, { passive: false })
  const [closer, wider] = element.querySelectorAll('.zoom button')
  closer.addEventListener('click', () => zoomTo(zoom + 1))
  wider.addEventListener('click', () => zoomTo(zoom - 1))

  const observer = new ResizeObserver(([entry]) => {
    ({ width, height } = entry.contentRect)
    if (width && !center) fit()
    draw()
  })
  observer.observe(element)
  return {
    spot(place) { spot = place; redraw() },
    remove() { observer.disconnect() },
  }
}
