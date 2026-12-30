// steps on the calendar instead of in milliseconds, or the night the clocks change
// would put everything after it an hour off. weeks run from monday

export function startOf(unit, at) {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  if (unit === 'week') d.setDate(d.getDate() - (d.getDay() + 6) % 7)
  else if (unit === 'month') d.setDate(1)
  else if (unit === 'year') d.setMonth(0, 1)
  return d.getTime()
}

export function step(unit, at, count) {
  const d = new Date(at), day = d.getDate()
  if (unit === 'day' || unit === 'week') d.setDate(day + count * (unit === 'week' ? 7 : 1))
  else {
    d.setMonth(d.getMonth() + count * (unit === 'year' ? 12 : 1))
    // a month back from the 31st stays inside the shorter month
    if (d.getDate() !== day) d.setDate(0)
  }
  return d.getTime()
}

export const daysBetween = (from, to) => Math.round((startOf('day', to) - startOf('day', from)) / 864e5)

// a week belongs to the year its thursday falls in
export function weekNumber(at) {
  const thursday = step('day', startOf('week', at), 3)
  return { week: Math.floor(daysBetween(startOf('year', thursday), thursday) / 7) + 1, year: new Date(thursday).getFullYear() }
}

// dates in addresses and date fields, always the local day
export function isoDay(at) {
  const d = new Date(at)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

export function fromIsoDay(text) {
  if (!/^\d{4}-\d\d-\d\d$/.test(text ?? '')) return null
  const [year, month, day] = text.split('-').map(Number)
  return new Date(year, month - 1, day).getTime()
}
