// markup built from text that came from a server, so everything is escaped unless
// it is itself the result of html``
class Markup {
  constructor(text) { this.text = text }
  toString() { return this.text }
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function piece(value) {
  if (value == null || value === false) return ''
  if (value instanceof Markup) return value.text
  if (Array.isArray(value)) return value.map(piece).join('')
  return String(value).replace(/[&<>"']/g, c => entities[c])
}

export function html(strings, ...values) {
  return new Markup(strings.reduce((out, s, i) => out + piece(values[i - 1]) + s))
}

export const raw = text => new Markup(text)
