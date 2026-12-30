import { html } from './html.js'
import { icon } from './icons.js'
import { showOverview } from './overview.js'
import { Timeline } from './timeline.js'
import { Statistics } from './statistics.js'
import { show, entryPage } from './detail.js'

const pane = id => document.getElementById(id)
const wide = matchMedia('(min-width: 900px)')
const tabs = document.querySelector('.tabs')
const timeline = new Timeline(pane('flow'), follow)
const statistics = new Statistics(pane('stats'), follow)

const names = [['overview', '#/', 'gauge', 'Overview'], ['flow', '#/timeline', 'timeline', 'Timeline'], ['stats', '#/statistics', 'bars', 'Statistics']]

// #/ is the overview, #/timeline the list, #/drive/12 and #/charge/5,6 one entry in it.
// under #/statistics every step is a page opened from the one before:
// #/statistics/month=2026-08-01/day=2026-08-28/drive=12
function current() {
  const path = location.hash.replace(/^#\/?/, '')
  if (/^(drive\/\d+|charge\/\d+(,\d+)*)$/.test(path)) return { tab: 'flow', open: path }
  const [first, ...rest] = path.split('/')
  if (first === 'statistics') return { tab: 'stats', open: rest.join('/') || null }
  return { tab: path === 'timeline' ? 'flow' : 'overview', open: null }
}

const timelinePage = path => ({
  path, back: 'timeline', order: timeline.routes, load: () => entryPage(...path.split('/')),
})

function statisticsPage(path) {
  const parent = path.split('/').slice(0, -1).join('/')
  const page = { path: `statistics/${path}`, back: `statistics${parent && `/${parent}`}`, deep: parent !== '', order: [] }
  const entry = path.match(/(?:^|\/)(drive|charge)=(\d+(?:,\d+)*)$/)
  if (!entry) return { ...page, version: statistics.version, load: () => statistics.page(path) }
  const run = parent && statistics.page(parent)?.routes || []
  return { ...page, order: run.map(route => `statistics/${parent}/${route}`), load: () => entryPage(entry[1], entry[2]) }
}

function follow() {
  const { tab, open } = current()
  document.body.dataset.tab = tab
  document.body.toggleAttribute('data-open', open != null)
  tabs.innerHTML = names.map(([key, href, name, title]) =>
    html`<a href="${href}" ${key === tab && html`aria-current="page"`}>${icon(name)}${title}</a>`).join('')
  if (tab === 'overview') return
  // the whole log is only fetched once somebody asks for it
  if (tab === 'stats' && !statistics.run) statistics.load()
  // beside the list there is always room for a page, so the newest one goes in
  const list = tab === 'flow' ? timeline : statistics
  const path = open ?? (wide.matches ? list.first : null)
  list.select(path)
  if (path) show(pane('detail'), tab === 'flow' ? timelinePage(path) : statisticsPage(path))
}

addEventListener('hashchange', follow)
wide.addEventListener('change', follow)
addEventListener('keydown', e => {
  const move = { ArrowLeft: 'Newer', ArrowRight: 'Older' }[e.key]
  if (!move || current().tab === 'overview' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('select, input')) return
  pane('detail').querySelector(`.end [aria-label=${move}][href]`)?.click()
})

// the car's state goes stale in a minute, the lists first when something new has ended
function refresh() {
  if (document.hidden) return
  const { tab } = current()
  if (tab === 'overview') return showOverview(pane('overview'))
  const list = tab === 'flow' ? timeline : statistics
  if (Date.now() - list.loaded > 3e5) list.load()
}
setInterval(refresh, 3e4)
addEventListener('visibilitychange', refresh)

showOverview(pane('overview'))
timeline.load()
follow()
