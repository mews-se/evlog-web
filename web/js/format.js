// english words, swedish numbers and dates, the way the app does it on a swedish phone
const locale = 'en-SE'
const currency = 'SEK'

const numbers = new Map()

export function number(value, decimals = 0) {
  if (!numbers.has(decimals)) {
    // half to even is what Foundation does, and the two should agree on the last digit
    numbers.set(decimals, new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals, maximumFractionDigits: decimals, roundingMode: 'halfEven', signDisplay: 'negative',
    }))
  }
  return numbers.get(decimals).format(value).replace('-', '−')
}

const dash = '–'
const unit = (suffix, decimals) => value => value == null ? dash : number(value, decimals) + suffix

export const kwh = unit(' kWh', 1)
// these two are rounded before they are written, and then a half goes up
const rounded = suffix => value => value == null ? dash : number(Math.sign(value) * Math.round(Math.abs(value))) + suffix
export const temp = rounded('°')
export const speed = rounded(' km/h')
const degrees = rounded('')
// "21°" when the modules agree, "18–21°" when they do not. below zero the dash needs air
// around it to not read as another minus
export const tempSpan = (low, high) => temp(low) === temp(high) ? temp(high)
  : `${degrees(low)}${degrees(low).startsWith('−') ? ' – ' : '–'}${temp(high)}`
export const consumption = unit(' Wh/km', 0)

// no thousands space, like the app
export const altitude = metres => metres == null ? dash : `${Math.round(metres)} m`
export const distance = (km, decimals = 1) => km == null ? dash : number(km, decimals) + ' km'
export const pct = (value, decimals = 1) => value == null ? dash : number(value, decimals) + ' %'
export const ratio = fraction => fraction == null ? dash : number(fraction * 100) + ' %'
export const kw = value => value == null ? dash : number(value, value < 10 ? 1 : 0) + ' kW'

// regen is under 1 kWh on nine drives in ten, where one decimal of kWh hides more than it shows
export function energy(value) {
  if (value == null) return dash
  return Math.abs(value) < 1 ? number(value * 1000) + ' Wh' : kwh(value)
}

const money = [0, 2].map(decimals => new Intl.NumberFormat(locale, {
  style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: decimals, maximumFractionDigits: decimals, roundingMode: 'halfEven',
}))
export const cost = (value, decimals = 0) => value == null ? dash : money[decimals ? 1 : 0].format(value)

export const pressure = unit(' bar', 1)
// "2,9 bar" when the four agree, "2,8–2,9 bar" when they do not
export function pressureSpan(bars) {
  if (!bars?.length) return dash
  const low = number(Math.min(...bars), 1), high = number(Math.max(...bars), 1)
  return (low === high ? high : `${low}–${high}`) + ' bar'
}

const regions = new Intl.DisplayNames('en', { type: 'region' })
export const country = code => regions.of(code.toUpperCase())
// regional indicator symbols: "se" becomes the swedish flag
export const flag = code => String.fromCodePoint(...[...code.toUpperCase()].map(c => 127397 + c.charCodeAt(0)))

export function duration(minutes) {
  if (minutes == null) return dash
  const m = Math.trunc(minutes)
  return m < 60 ? `${m} min` : `${Math.trunc(m / 60)} h ${m % 60} min`
}

export function battery(details) {
  const from = details?.start_battery_level, to = details?.end_battery_level
  return from == null || to == null ? null : `${from} → ${to} %`
}

const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' })
const weekdayHour = new Intl.DateTimeFormat(locale, { weekday: 'short', hour: '2-digit' })
// browsers write Sept, the app Sep
const dates = options => {
  const format = new Intl.DateTimeFormat(locale, { month: 'short', ...options })
  return {
    format: at => format.format(at).replace('Sept', 'Sep'),
    // and 24–30 Dec without the air
    span: (from, to) => format.formatRange(from, to).replaceAll('Sept', 'Sep').replace(/(\d)–(\d)/, '$1 – $2'),
  }
}
const dayMonth = dates({ day: 'numeric' }), dayMonthYear = dates({ day: 'numeric', year: 'numeric' }), monthYear = dates({ year: 'numeric' }), monthOnly = dates({})
const wholeMonth = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })

export const startOfDay = at => new Date(at).setHours(0, 0, 0, 0)
const sameYear = at => new Date(at).getFullYear() === new Date().getFullYear()

export const time = at => at == null ? dash : clock.format(at)
export const dayTime = at => weekdayHour.format(at)
// the year only when it is not this one
export const shortDate = at => (sameYear(at) ? dayMonth : dayMonthYear).format(at)

export function day(at) {
  const today = startOfDay(Date.now())
  if (startOfDay(at) === today) return 'Today'
  if (startOfDay(at) === startOfDay(today - 1)) return 'Yesterday'
  return `${weekday.format(at)}, ${shortDate(at)}`
}

export const date = at => dayMonthYear.format(at)
export const month = at => wholeMonth.format(at)
// along an axis: the months, with the year standing in for january
export const monthTick = at => new Date(at).getMonth() ? monthOnly.format(at) : String(new Date(at).getFullYear())
export const dateSpan = (from, to) => dayMonthYear.span(from, to)

export function monthSpan(from, to) {
  const [first, last] = [monthYear.format(from), monthYear.format(to)]
  return first === last ? first : `${first} – ${last}`
}

export function since(at) {
  if (at == null) return dash
  return startOfDay(at) === startOfDay(Date.now()) ? time(at) : `${dayMonth.format(at)}, ${time(at)}`
}
