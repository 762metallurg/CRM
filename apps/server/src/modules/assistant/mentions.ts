// Which records an answer is about. They are taken from what the tools returned, which was read as the asker, and
// never from the model's words, so a message that talks the model round cannot make up a link.
import type { TimelineRecord } from '@nytka/shared'

export interface Mention {
  record: TimelineRecord
  name: string
}

const maxMentions = 8

type Key = 'contactId' | 'companyId' | 'dealId'
/** What the items of a tool's own list are. */
const listed: Record<string, Key> = {
  list_contacts: 'contactId',
  get_contact: 'contactId',
  list_companies: 'companyId',
  get_company: 'companyId',
  list_deals: 'dealId',
  get_deal: 'dealId',
}
/** Lists named for what they hold, as in the answers of `search` and `get_deal`. */
const named: Record<string, Key> = { contacts: 'contactId', companies: 'companyId', deals: 'dealId' }
/** A reference to another record: its id field and the field that names it. */
const references: [Key, string][] = [
  ['contactId', 'contactName'],
  ['companyId', 'companyName'],
  ['dealId', 'dealTitle'],
]

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

function collect(value: unknown, kind: Key | undefined, add: (key: Key, id: unknown, name: unknown) => void) {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, kind, add)
    return
  }
  if (value === null || typeof value !== 'object') return
  const node = value as Record<string, unknown>
  if (kind) add(kind, node.id, node.name ?? node.title)
  for (const [key, name] of references) add(key, node[key], node[name])
  // A note found by search says which record it is on.
  const on = node.record as Partial<Record<Key, unknown>> | undefined
  for (const [key] of references) add(key, on?.[key], node.name)
  for (const [field, child] of Object.entries(node)) {
    collect(child, named[field] ?? (field === 'items' ? kind : undefined), add)
  }
}

const words = (value: string) => value.toLocaleLowerCase('uk').match(/[\p{L}\p{N}]+/gu) ?? []
/** Ukrainian names change their endings, so a longer word is matched by all but its last two letters. */
const stem = (word: string) => (word.length > 4 ? word.slice(0, -2) : word)

export function mentioned(answer: string, results: { tool: string; value: unknown }[]): Mention[] {
  const said = words(answer)
  if (said.length === 0) return []
  const found = new Map<string, Mention & { at: number }>()
  const add = (key: Key, id: unknown, name: unknown) => {
    const uuid = text(id)
    const title = text(name)
    if (!uuid || !title || found.has(uuid)) return
    const parts = words(title)
    const places = parts.map((part) => said.findIndex((word) => word.startsWith(stem(part))))
    if (parts.length === 0 || places.includes(-1)) return
    found.set(uuid, { record: { [key]: uuid } as unknown as TimelineRecord, name: title, at: Math.min(...places) })
  }
  for (const { tool, value } of results) collect(value, listed[tool], add)
  return [...found.values()]
    .sort((a, b) => a.at - b.at)
    .slice(0, maxMentions)
    .map(({ record, name }) => ({ record, name }))
}
