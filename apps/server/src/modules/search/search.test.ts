import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { company, contact } from '../contacts/schema.ts'
import { companyMatches, contactMatches } from './queries.ts'
import { tuneForSearch } from './service.ts'
import { searchWords, snippet } from './terms.ts'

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
    expect(result).toEqual({ contacts: [], companies: [], notes: [] })
  })

  it('never shows another workspace’s records', async () => {
    const mine = await testWorkspace(db)
    const theirs = await testWorkspace(db)
    const { id: companyId } = await theirs.api.companies.create({ name: 'Таємна фірма' })
    const { id: contactId } = await theirs.api.contacts.create({ name: 'Таємний Клієнт', companyId })
    await theirs.api.contacts.addNote({ record: { contactId }, body: 'таємна домовленість' })

    for (const q of ['таєм', 'тамна', 'Клієнт']) {
      expect(await mine.api.search.global({ q }), q).toEqual({ contacts: [], companies: [], notes: [] })
    }
    expect((await theirs.api.search.global({ q: 'таєм' })).contacts).toHaveLength(1)
  })

  it('is answered from the trigram indexes', async () => {
    const { workspaceId, userId } = await testWorkspace(db)
    const ctx = { db, workspaceId, userId }
    const rows = Array.from({ length: 5000 }, (_, i) => {
      const name = `${crypto.randomUUID().slice(0, 13)} ${i}`
      return { workspaceId, name, searchText: name }
    })
    await db.insert(contact).values(rows)
    await db.insert(company).values(rows)
    // Vacuum too: rows still waiting to be merged into a GIN index make it look expensive.
    await db.execute(sql`vacuum analyze contact, company`)

    const words = searchWords('Бондаренко Мар')
    await db.transaction(async (tx) => {
      await tuneForSearch(tx)
      for (const [query, index] of [
        [contactMatches(tx, ctx, words), 'contact_search_idx'],
        [companyMatches(tx, ctx, words), 'company_search_idx'],
      ] as const) {
        // The raw result is node-postgres's own, which drizzle's types do not spell out.
        const plan = (await tx.execute(sql`explain ${query.getSQL()}`)) as unknown as { rows: object[] }
        expect(JSON.stringify(plan.rows)).toContain(index)
      }
    })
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
