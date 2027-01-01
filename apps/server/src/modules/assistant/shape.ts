// Makes a procedure's answer short and plain enough for a model.

const maxItems = 30
const maxText = 600
/** Money is held in minor units under these names; see `reports` for the last two. */
const money = new Set(['amount', 'value', 'forecast'])
const instant = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)$/
/** Of no use to a model. */
const dropped = new Set(['clientKey'])

/** Times as the user's clock shows them, money in whole units, long lists and texts cut, empty fields left out. */
export function shape(value: unknown, timeZone: string): unknown {
  const clock = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' })
  const walk = (node: unknown, key: string): unknown => {
    if (node instanceof Date) return clock.format(node)
    if (typeof node === 'number') return money.has(key) ? node / 100 : node
    if (typeof node === 'string') {
      if (instant.test(node)) return clock.format(new Date(node))
      return node.length > maxText ? `${node.slice(0, maxText)}…` : node
    }
    if (Array.isArray(node)) {
      const items = node.slice(0, maxItems).map((item) => walk(item, key))
      return node.length > maxItems ? [...items, `${node.length - maxItems} more not shown`] : items
    }
    if (node === null || typeof node !== 'object') return node
    return Object.fromEntries(
      Object.entries(node)
        .filter(([name, field]) => field !== null && field !== undefined && field !== '' && !dropped.has(name))
        .map(([name, field]) => [name, walk(field, name)]),
    )
  }
  return walk(value, '')
}
