import { html } from './html.js'

const tile = 256
const minZoom = 3, maxZoom = 18
// where a place lies on a world one tile wide, which doubles with every step in
const world = ([lat, lon]) => {
  const s = Math.sin(lat * Math.PI / 180)
  return [(lon + 180) / 360 * tile, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * tile]
}

const pin = p => html`<div class="post fill-${p.tint} ${p.small && 'small'}" title="${p.small && p.label}">${p.icon}${!p.small && html`<span>${p.label}</span>`}</div>`

// a small slippy map on OpenStreetMap's tiles: drag, pinch and buttons. the wheel only
// zooms with ctrl or cmd held, otherwise it would swallow the page's own scrolling. a
// page that is all map has none, and says so with free.
// tracks: [[lat, lon]…] each, rings the same with a tint, posts: { lat, lon, tint, icon, label, small }
export function tileMap(element, { tracks = [], rings = [], posts = [], here = null, zoom: fixed, free }) {
  element.innerHTML = html`<div class="tiles-layer"></div>
    <svg class="track" aria-hidden="true">${rings.map(r => html`<path class="area ${r.tint}"/><path class="ring ${r.tint} ${r.dashed && 'dashed'}"/>`)}<path class="path"/></svg>
    <div class="posts"></div>
    <div class="here" hidden></div>
    <div class="zoom"><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">−</button></div>
    <a class="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>`
  const layer = element.querySelector('.tiles-layer'), svg = element.querySelector('.track'), path = svg.querySelector('.path')
  const pins = element.querySelector('.posts'), dot = element.querySelector('.here')
  const images = new Map()
  const outlines = rings.map(r => r.points.map(world))
  let lines, marks, spot = here
  let width = 0, height = 0, zoom = null, center = null, reach = null

  function frame() {
    const points = [...lines.flat(), ...outlines.flat(), ...posts.filter(p => !p.small).map(p => world([p.lat, p.lon]))]
    if (!points.length && spot) points.push(world(spot))
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of points) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x)
      y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }
    if (!points.length) { x0 = y0 = 0; x1 = y1 = tile }
    // room for a post and its name at either end, a ring can go closer to the edge
    const [across, down] = rings.length ? [16, 16] : [60, 90]
    const fits = Math.floor(Math.log2(Math.min((width - across) / (x1 - x0 || 1e-9), (height - down) / (y1 - y0 || 1e-9))))
    zoom = points.length > 1 || !fixed ? Math.min(16, Math.max(minZoom, fits)) : fixed
    center = [(x0 + x1) / 2 * 2 ** zoom, (y0 + y1) / 2 * 2 ** zoom]
    reach = null
  }

  // only what is around the view goes into the path. years of driving would be millions
  // of pixels across at street level
  function trace(points) {
    const scale = 2 ** zoom, w = reach.x1 - reach.x0, h = reach.y1 - reach.y0
    let line = '', from = null, down = false
    points.forEach(([wx, wy], i) => {
      const x = wx * scale - reach.x0, y = wy * scale - reach.y0
      // a drive logs four points a second, most of them closer than a pixel apart
      if (from && i < points.length - 1 && Math.hypot(x - from[0], y - from[1]) < 1.5) return
      const near = from && Math.max(x, from[0]) > 0 && Math.min(x, from[0]) < w && Math.max(y, from[1]) > 0 && Math.min(y, from[1]) < h
      if (near) line += `${down ? '' : `M${from[0].toFixed(1)} ${from[1].toFixed(1)}`}L${x.toFixed(1)} ${y.toFixed(1)}`
      down = near
      from = [x, y]
    })
    return line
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

    // drawn a view further out on every side, so a drag only moves it
    if (!reach || left < reach.x0 || top < reach.y0 || left + width > reach.x1 || top + height > reach.y1) {
      reach = { x0: left - width, y0: top - height, x1: left + 2 * width, y1: top + 2 * height }
      path.setAttribute('d', lines.map(trace).join(''))
      outlines.forEach((points, i) => {
        const [area, ring] = svg.querySelectorAll(`path:nth-child(${2 * i + 1}), path:nth-child(${2 * i + 2})`)
        if (!rings[i].dashed) area.setAttribute('d', `M${points.map(([x, y]) => `${(x * count - reach.x0).toFixed(1)} ${(y * count - reach.y0).toFixed(1)}`).join('L')}z`)
        ring.setAttribute('d', trace(points))
      })
    }
    svg.style.transform = `translate(${reach.x0 - left}px, ${reach.y0 - top}px)`
    const put = (node, place) => {
      const [x, y] = world(place)
      node.style.transform = `translate(${x * count - left}px, ${y * count - top}px)`
    }
    posts.forEach((p, i) => put(marks[i], [p.lat, p.lon]))
    dot.hidden = !spot
    if (spot) put(dot, spot)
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
    reach = null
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
    if (!free && !e.ctrlKey && !e.metaKey) return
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

  function setPosts(list) {
    posts = list
    pins.innerHTML = html`${posts.map(pin)}`
    marks = [...pins.children]
  }
  function setTracks(list) {
    lines = list.map(points => points.map(world))
    if (width) frame()
  }
  setPosts(posts)
  setTracks(tracks)

  const observer = new ResizeObserver(([entry]) => {
    ({ width, height } = entry.contentRect)
    reach = null
    if (width && !center) frame()
    draw()
  })
  observer.observe(element)
  return {
    spot(place) { spot = place; redraw() },
    tracks(list) { setTracks(list); redraw() },
    posts(list) { setPosts(list); redraw() },
    remove() { observer.disconnect() },
  }
}
