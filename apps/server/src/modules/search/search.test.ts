import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { snippet } from './terms.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

const names = (rows: { name: string }[]) => rows.map((row) => row.name)

describe('global search', () => {
  it('finds names in either order, with any apostrophe, and despite typos', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'Марʼяна Бондаренко' })
    await api.contacts.create({ name: 'Олена Коваль' })
    await api.contacts.create({ name: 'Денис Кравчук' })
    const find = async (q: string) => names((await api.search.global({ q })).contacts)

    for (const q of ['бондаренко мар’яна', "МАР'ЯНА", 'мар`яна', 'маряна', 'Бондраенко', 'бонда']) {
      expect(await find(q), q).toEqual(['Марʼяна Бондаренко'])
    }
    for (const q of ['Коваль Олена', 'Ковль', 'олна коваль']) expect(await find(q), q).toEqual(['Олена Коваль'])
    for (const q of ['Шевченко', '100%', 'о', '  ']) expect(await find(q), q).toEqual([])
  })

  it('finds by email, phone and telegram, without guessing at numbers', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({
      name: 'Ігор Мельник',
      companyName: 'Явір',
      channels: [
        { kind: 'phone', value: '067 123 45 67' },
        { kind: 'email', value: 'ihor@yavir.ua' },
        { kind: 'telegram', value: '@ihor_m' },
      ],
    })

    for (const q of ['067 123 45 67', '(067) 123-45', '+380671234567', 'ihor@yav', '@ihor_m']) {
      expect((await api.search.global({ q })).contacts, q).toMatchObject([
        { name: 'Ігор Мельник', companyName: 'Явір', email: 'ihor@yavir.ua', phone: '067 123 45 67' },
      ])
    }
    for (const q of ['0671234999', 'ihor@other']) expect((await api.search.global({ q })).contacts, q).toEqual([])
  })

  it('puts exact matches before near ones and returns only a few', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'Петро Коваленко' })
    await api.contacts.create({ name: 'Анна Коваль' })
    for (let i = 0; i < 8; i++) await api.companies.create({ name: `Коваль і партнери ${i}` })

    const result = await api.search.global({ q: 'коваль' })
    expect(names(result.contacts)[0]).toBe('Анна Коваль')
    expect(result.companies).toHaveLength(5)
  })

  it('ranks a whole word above the start of one, and that above its middle', async () => {
    const { api } = await testWorkspace(db)
    // Created worst first, so that the order cannot come from which is newest.
    for (const name of ['Іван', 'Іванна', 'Селіван']) await api.contacts.create({ name: `Петро ${name}` })
    for (const name of ['Селіван', 'Іванна', 'Іван']) await api.companies.create({ name })

    const result = await api.search.global({ q: 'іван' })
    expect(names(result.contacts)).toEqual(['Петро Іван', 'Петро Іванна', 'Петро Селіван'])
    expect(names(result.companies)).toEqual(['Іван', 'Іванна', 'Селіван'])
    // Signs that mean something to a regular expression are only text.
    for (const q of ['(іван', 'іван+', '[a-z]{2}', 'a\\m|.*']) {
      await expect(api.search.global({ q }), q).resolves.toBeDefined()
    }
  })

  it('finds a note by a word with an apostrophe, however it was written', async () => {
    const { api } = await testWorkspace(db)
    const { id: contactId } = await api.contacts.create({ name: 'Олена' })
    await api.contacts.addNote({ record: { contactId }, body: 'Пам’ятати про знижку' })
    for (const q of ["пам'ятати", 'ПАМʼЯТАТИ', 'знижку']) {
      expect((await api.search.global({ q })).notes, q).toHaveLength(1)
    }
  })

  it('matches companies by name and domain, and notes by their text', async () => {
    const { api } = await testWorkspace(db)
    const { id: companyId } = await api.companies.create({ name: 'ТОВ «Явір»', domain: 'yavir.ua' })
    const { id: contactId } = await api.contacts.create({ name: 'Олена Коваль', companyId })
    await api.contacts.addNote({ record: { contactId }, body: 'Просила рахунок\nдо п’ятниці' })
    await api.contacts.addNote({ record: { companyId }, body: 'Переїхали на Подол' })

    for (const q of ['явір', 'yavir.ua', 'Явр']) {
      const found = (await api.search.global({ q })).companies
      expect(names(found), q).toEqual(q === 'Явр' ? [] : ['ТОВ «Явір»'])
    }
    expect((await api.search.global({ q: "п'ятниці рахунок" })).notes).toMatchObject([
      { record: { contactId }, name: 'Олена Коваль', snippet: 'Просила рахунок до п’ятниці' },
    ])
    expect((await api.search.global({ q: 'подол' })).notes).toMatchObject([
      { record: { companyId }, name: 'ТОВ «Явір»' },
    ])
  })

  it('finds deals by title, open ones first, and their notes under the deal', async () => {
    const { api } = await testWorkspace(db)
    await api.pipelines.ensure({ name: 'Воронка', stages: [{ name: 'Нові', probability: 10 }] })
    const stageId = (await api.pipelines.list())[0]?.stages[0]?.id ?? ''
    const { id: won } = await api.deals.create({ title: 'Редизайн сайту', stageId, companyName: 'Явір' })
    await api.deals.setStatus({ id: won, status: 'won' })
    const { id } = await api.deals.create({ title: 'Редизайн сайту', stageId, amount: 500 })
    await api.deals.addNote({ dealId: id, body: 'Погодили макет' })

    expect((await api.search.global({ q: 'редзайн' })).deals).toMatchObject([
      { id, status: 'open', stageName: 'Нові', companyName: null, amount: 500 },
      { id: won, status: 'won', companyName: 'Явір' },
    ])
    expect((await api.search.global({ q: 'макет' })).notes).toMatchObject([
      { record: { dealId: id }, name: 'Редизайн сайту' },
    ])

    const other = await testWorkspace(db)
    expect((await other.api.search.global({ q: 'редизайн' })).deals).toEqual([])
    await api.deals.delete({ ids: [id, won] })
    const gone = await api.search.global({ q: 'редизайн' })
    expect(gone.deals).toEqual([])
    expect((await api.search.global({ q: 'макет' })).notes).toEqual([])
  })

  it('lists the people of a company found by name, after those found by their own', async () => {
    const { api } = await testWorkspace(db)
    const { id: companyId } = await api.companies.create({ name: 'Смерека' })
    await api.contacts.create({ name: 'Олена Коваль', companyId })
    await api.contacts.create({ name: 'Смерека Іван' })
    const { id: gone } = await api.contacts.create({ name: 'Петро Звільнений', companyId })
    await api.contacts.delete({ ids: [gone] })
    const find = async (q: string) => names((await api.search.global({ q })).contacts)

    expect(await find('смерека')).toEqual(['Смерека Іван', 'Олена Коваль'])

    for (let i = 0; i < 8; i++) await api.contacts.create({ name: `Працівник ${i}`, companyId })
    const found = await find('смерека')
    expect(found).toHaveLength(5)
    expect(found[0]).toBe('Смерека Іван')
    expect(new Set(found).size).toBe(5)
  })

  it('finds words of digits and dashes as typed, and phones however they are typed', async () => {
    const { api } = await testWorkspace(db)
    await api.companies.create({ name: 'Shop 24-7' })
    const { id } = await api.contacts.create({ name: 'Виставка 2024-2025' })
    await api.contacts.addNote({ record: { contactId: id }, body: 'Працюють 24-7' })
    await api.contacts.create({ name: 'Олена', channels: [{ kind: 'phone', value: '067 123 45 67' }] })

    expect(names((await api.search.global({ q: '24-7' })).companies)).toEqual(['Shop 24-7'])
    expect((await api.search.global({ q: '24-7' })).notes).toHaveLength(1)
    expect(names((await api.search.global({ q: '2024-2025' })).contacts)).toEqual(['Виставка 2024-2025'])
    expect(names((await api.companies.list({ q: 'shop 24-7' })).items)).toEqual(['Shop 24-7'])
    expect(names((await api.contacts.list({ q: '2024-2025' })).items)).toEqual(['Виставка 2024-2025'])
    for (const q of ['(067) 123-45', '067-123']) {
      expect(names((await api.search.global({ q })).contacts), q).toEqual(['Олена'])
      expect(names((await api.contacts.list({ q })).items), q).toEqual(['Олена'])
    }
  })

  it('ignores deleted records and notes', async () => {
    const { api } = await testWorkspace(db)
    const { id: companyId } = await api.companies.create({ name: 'Смерека' })
    const { id: contactId } = await api.contacts.create({ name: 'Смерека Іван', companyId })
    await api.contacts.addNote({ record: { contactId }, body: 'смерека у дворі' })
    await api.contacts.addNote({ record: { companyId }, body: 'смерека в офісі' })

    await api.contacts.delete({ ids: [contactId] })
    let result = await api.search.global({ q: 'смерека' })
    expect(result.contacts).toEqual([])
    expect(result.notes.map((n) => n.snippet)).toEqual(['смерека в офісі'])

    await api.timeline.deleteNote({ id: result.notes[0]?.id ?? '' })
    expect((await api.search.global({ q: 'смерека' })).notes).toEqual([])

    await api.companies.delete({ ids: [companyId] })
    result = await api.search.global({ q: 'смерека' })
    expect(result).toEqual({ contacts: [], companies: [], deals: [], notes: [] })
  })

  it('never shows another workspace’s records', async () => {
    const mine = await testWorkspace(db)
    const theirs = await testWorkspace(db)
    const { id: companyId } = await theirs.api.companies.create({ name: 'Таємна фірма' })
    const { id: contactId } = await theirs.api.contacts.create({ name: 'Таємний Клієнт', companyId })
    await theirs.api.contacts.addNote({ record: { contactId }, body: 'таємна домовленість' })

    for (const q of ['таєм', 'тамна', 'Клієнт']) {
      expect(await mine.api.search.global({ q }), q).toEqual({ contacts: [], companies: [], deals: [], notes: [] })
    }
    expect((await theirs.api.search.global({ q: 'таєм' })).contacts).toHaveLength(1)
  })
})

describe('note snippets', () => {
  it('cuts a long note around the match', () => {
    const body = `${'а '.repeat(100)}рахунок ${'б '.repeat(100)}`
    const cut = snippet(body, ['рахунок'])
    expect(cut).toMatch(/^….*рахунок.*…$/)
    expect(cut.length).toBeLessThanOrEqual(92)
  })
})
