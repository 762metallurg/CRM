// Sample data for local work and, later, the public demo. The same options always give the same records.
// Addresses use the reserved .example domain and phones the unused +380 00 code, so nobody real is reached.
import type { ServiceContext } from '../../platform/context.ts'
import { insertNotes, type NewActivity, recordActivities } from '../timeline/index.ts'
import { type ChannelInput, channelRows, contactSearchText } from './channels.ts'
import { companySearchText } from './companies.ts'
import { newIds } from './import.ts'
import { company, contact, contactChannel } from './schema.ts'

const words = (text: string) => text.split(', ')

const uk = {
  first: words(
    'Олена, Андрій, Ірина, Тарас, Марʼяна, Денис, Оксана, Богдан, Юлія, Максим, Наталія, Остап, Софія, Роман, Ганна, Ігор, Катерина, Назар, Леся, Євген, Дарина, Василь, Христина, Ярема',
  ),
  last: words(
    'Коваленко, Шевченко, Бондаренко, Ткаченко, Кравчук, Мельник, Олійник, Поліщук, Савчук, Гнатюк, Лисенко, Марченко, Руденко, Петренко, Левченко, Клименко, Романюк, Іваненко, Ґудзь, Єрмак, Костенко, Сидорчук, Яремчук, Данилюк',
  ),
  stem: words(
    'Явір, Дніпро, Карпати, Обрій, Калина, Сокіл, Джерело, Вежа, Лан, Зоря, Мрія, Барвінок, Крона, Причал, Джміль, Смерека, Орбіта, Гердан, Поділля, Таврія',
  ),
  kind: words('Трейд, Логістик, Буд, Софт, Агро, Маркет, Дизайн, Енерго, Фуд, Меблі, Друк, Сервіс'),
  city: words('Київ, Львів, Одеса, Харків, Дніпро, Вінниця, Луцьк, Полтава, Ужгород, Чернівці'),
  notes: [
    'Просили надіслати комерційну пропозицію до пʼятниці.',
    'Бюджет погоджує директор, рішення після наради.',
    'Зручніше писати в Telegram, дзвонити після 14:00.',
    'Цікавить річна підписка зі знижкою.',
    'Познайомилися на конференції, хочуть демо для команди.',
    'Порівнюють нас із двома іншими постачальниками.',
    'Домовилися повернутися до розмови наступного місяця.',
  ],
}

const en = {
  first: words(
    'Emma, James, Olivia, Liam, Sophia, Noah, Mia, Lucas, Grace, Henry, Chloe, Owen, Nora, Ethan, Ruby, Adam, Clara, Leo, Alice, Daniel, Hannah, Oscar, Julia, Samuel',
  ),
  last: words(
    'Carter, Bennett, Hughes, Foster, Brooks, Hayes, Morgan, Reed, Parker, Collins, Ward, Price, Sutton, Ellis, Harper, Porter, Walsh, Barnes, Fletcher, Lawson, Mercer, Dalton, Shaw, Whitaker',
  ),
  stem: words(
    'Northwind, Bluepeak, Ironwood, Silverline, Meadow, Harbor, Summit, Cedar, Brightway, Lakeside, Redstone, Foxglove, Kestrel, Granite, Willow, Beacon, Larkspur, Copperfield, Halden, Marlow',
  ),
  kind: words('Labs, Logistics, Studio, Foods, Systems, Partners, Trading, Works, Digital, Supply, Health, Energy'),
  city: words('London, Berlin, Warsaw, Dublin, Vienna, Prague, Tallinn, Lisbon, Oslo, Riga'),
  notes: [
    'Asked for a proposal by Friday.',
    'The director signs off on the budget after the next meeting.',
    'Prefers email; call only after 2 pm.',
    'Interested in an annual plan with a discount.',
    'Met at a conference and wants a demo for the team.',
    'Comparing us with two other suppliers.',
    'Agreed to pick this up again next month.',
  ],
}

const latin: Record<string, string> = Object.fromEntries(
  'а:a б:b в:v г:h ґ:g д:d е:e є:ie ж:zh з:z и:y і:i ї:i й:i к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f х:kh ц:ts ч:ch ш:sh щ:shch ю:iu я:ia'
    .split(' ')
    .map((pair) => pair.split(':') as [string, string]),
)
const slug = (text: string) => [...text.toLowerCase()].map((c) => latin[c] ?? (/[a-z0-9]/.test(c) ? c : '')).join('')

/** A small seeded generator (mulberry32): `Math.random` could not repeat a data set. */
function random(seed: number) {
  let state = seed
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
  const below = (n: number) => Math.floor(next() * n)
  return { next, below, pick: <T>(list: T[]) => list[below(list.length)] as T }
}

const day = 86_400_000
/** Rows per insert statement: PostgreSQL allows 65535 parameters in one. */
const chunkSize = 1000
const chunks = <T>(list: T[]) =>
  Array.from({ length: Math.ceil(list.length / chunkSize) }, (_, i) => list.slice(i * chunkSize, (i + 1) * chunkSize))

interface SeedOptions {
  /** Contacts to create. Companies and notes grow with it. */
  count: number
  seed?: number
  /** Records are dated within the half year before this. */
  now?: Date
}

function plan({ count, seed = 1, now = new Date() }: SeedOptions) {
  const rand = random(seed)
  const between = (from: number) => new Date(from + rand.next() * (now.getTime() - from))

  const companies = Array.from({ length: Math.ceil(count / 5) }, (_, i) => {
    const language = i % 3 === 2 ? en : uk
    // Every name once, then with a city, then numbered.
    const n = language === uk ? Math.floor(i / 3) * 2 + (i % 3) : Math.floor(i / 3)
    const plain = language.stem.length * language.kind.length
    const round = Math.floor(n / plain)
    const name = [
      language.stem[n % language.stem.length],
      // Shifted by the stem, so neighbouring companies are not all of one kind.
      language.kind[((n % language.stem.length) + Math.floor(n / language.stem.length)) % language.kind.length],
      round > 0 && language.city[(round - 1) % language.city.length],
      round > language.city.length && Math.ceil(round / language.city.length),
    ]
      .filter(Boolean)
      .join(' ')
    const domain = `${slug(name)}.example`
    return { name, domain, language, createdAt: between(now.getTime() - 180 * day) }
  })

  const contacts = Array.from({ length: count }, (_, i) => {
    const companyIndex = rand.below(companies.length)
    const employer = companies[companyIndex] as (typeof companies)[number]
    const { language } = employer
    const first = rand.pick(language.first)
    const last = rand.pick(language.last)
    const number = String(i).padStart(7, '0')
    const channels: ChannelInput[] = [
      { kind: 'email', value: `${slug(first)}.${slug(last)}${i}@${employer.domain}` },
      { kind: 'phone', value: `+38 (000) ${number.slice(0, 3)}-${number.slice(3, 5)}-${number.slice(5)}` },
    ]
    if (rand.next() < 0.3) channels.push({ kind: 'telegram', value: `${slug(first)}_${slug(last)}_${i}` })
    const createdAt = between(employer.createdAt.getTime())
    const notes =
      rand.next() < 0.25
        ? Array.from({ length: 1 + rand.below(3) }, () => ({
            body: rand.pick(language.notes),
            createdAt: between(createdAt.getTime()),
          }))
        : []
    const lastActivityAt = new Date(Math.max(createdAt.getTime(), ...notes.map((n) => n.createdAt.getTime())))
    return { name: `${first} ${last}`, companyIndex, channels, createdAt, lastActivityAt, notes }
  })
  // Ids are handed out in this order, so "newest first" by id agrees with the creation dates.
  contacts.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  return { companies, contacts }
}

/** Adds sample companies, contacts and notes to the workspace, all in one transaction. */
export async function seedWorkspace(ctx: ServiceContext, options: SeedOptions) {
  const { companies, contacts } = plan(options)
  const { workspaceId, userId: ownerId } = ctx

  return ctx.db.transaction(async (tx) => {
    const companyIds = await newIds(tx, companies.length)
    const companyRows = companies.map((c, i) => ({
      id: companyIds[i] as string,
      workspaceId,
      ownerId,
      name: c.name,
      domain: c.domain,
      searchText: companySearchText(c),
      createdAt: c.createdAt,
      updatedAt: c.createdAt,
    }))
    for (const rows of chunks(companyRows)) await tx.insert(company).values(rows)

    const contactIds = await newIds(tx, contacts.length)
    const contactRows = contacts.map((c, i) => ({
      id: contactIds[i] as string,
      workspaceId,
      ownerId,
      name: c.name,
      companyId: companyIds[c.companyIndex] as string,
      searchText: contactSearchText(c.name, c.channels),
      lastActivityAt: c.lastActivityAt,
      createdAt: c.createdAt,
      updatedAt: c.createdAt,
    }))
    for (const rows of chunks(contactRows)) await tx.insert(contact).values(rows)
    const channels = contacts.flatMap((c, i) => channelRows(workspaceId, contactIds[i] as string, c.channels, true))
    for (const rows of chunks(channels)) await tx.insert(contactChannel).values(rows)

    const noteIds = await newIds(
      tx,
      contacts.reduce((sum, c) => sum + c.notes.length, 0),
    )
    const notes: { id: string; body: string; createdAt: Date }[] = []
    const activities: (NewActivity & { occurredAt: Date })[] = companyRows.map((c) => ({
      type: 'created',
      companyId: c.id,
      occurredAt: c.createdAt,
    }))
    contacts.forEach((c, i) => {
      const ids = { contactId: contactIds[i] as string, companyId: companyIds[c.companyIndex] as string }
      activities.push({ type: 'created', ...ids, occurredAt: c.createdAt })
      for (const n of c.notes) {
        const noteId = noteIds[notes.length] as string
        notes.push({ id: noteId, ...n })
        activities.push({ type: 'note', ...ids, noteId, occurredAt: n.createdAt })
      }
    })
    for (const rows of chunks(notes)) await insertNotes(tx, ctx, rows)
    activities.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
    for (const rows of chunks(activities)) await recordActivities(tx, ctx, rows)

    return { companies: companies.length, contacts: contacts.length, notes: notes.length }
  })
}
