import { html } from './html.js'
import { icon } from './icons.js'
import { showOverview } from './overview.js'
import { Timeline } from './timeline.js'
import { showDetail } from './detail.js'

const pane = id => document.getElementById(id)
const wide = matchMedia('(min-width: 900px)')
const tabs = document.querySelector('.tabs')
const timeline = new Timeline(pane('flow'), follow)

// #/ is the overview, #/timeline the list, #/drive/12 and #/charge/5,6 one entry
function current() {
  const path = location.hash.replace(/^#\/?/, '')
  if (/^(drive\/\d+|charge\/\d+(,\d+)*)$/.test(path)) return { view: 'detail', route: path }
  return { view: path === 'timeline' ? 'flow' : 'overview' }
}

function follow() {
  const { view, route } = current()
  document.body.dataset.view = view
  tabs.innerHTML = [['overview', '#/', 'gauge', 'Overview'], ['flow', '#/timeline', 'timeline', 'Timeline']].map(([key, href, name, title]) =>
    html`<a href="${href}" ${(key === 'overview') === (view === 'overview') && html`aria-current="page"`}>${icon(name)}${title}</a>`).join('')
  if (view === 'overview') return
  // beside the list there is always room for an entry, so the newest one goes in
  const open = route ?? (wide.matches ? timeline.routes[0] : null)
  timeline.select(open)
  if (open) showDetail(pane('detail'), open, timeline.routes)
}

addEventListener('hashchange', follow)
wide.addEventListener('change', follow)
addEventListener('keydown', e => {
  const { view, route } = current()
  const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
  if (!move || view === 'overview' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('select')) return
  const next = timeline.routes[timeline.routes.indexOf(route ?? timeline.routes[0]) + move]
  if (next) location.hash = `#/${next}`
})

// the car's state goes stale in a minute, the list first when something new has ended
function refresh() {
  if (document.hidden) return
  if (current().view === 'overview') showOverview(pane('overview'))
  else if (Date.now() - timeline.loaded > 3e5) timeline.load()
}
setInterval(refresh, 3e4)
addEventListener('visibilitychange', refresh)

showOverview(pane('overview'))
timeline.load()
follow()
