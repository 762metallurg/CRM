import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

const email = (value: string) => ({ kind: 'email' as const, value })
const phone = (value: string) => ({ kind: 'phone' as const, value })
const names = (page: { items: { name: string }[] }) => page.items.map((c) => c.name)

describe('contacts', () => {
  it('returns the company, owner and primary channels of a contact', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({
      name: 'Олена Коваль',
      companyName: 'ТОВ «Явір»',
      channels: [phone('067 123 45 67'), email('Olena@Yavir.ua'), email('second@yavir.ua')],
    })

    const [row] = (await api.contacts.list({})).items
    expect(row).toMatchObject({
      id,
      companyName: 'ТОВ «Явір»',
      ownerName: 'Олексій',
      email: 'Olena@Yavir.ua',
      phone: '067 123 45 67',
    })
    expect((await api.contacts.get({ id })).channels).toHaveLength(3)
    expect((await api.companies.list({})).items[0]?.contactCount).toBe(1)
  })

  it('finds by name in either order, apostrophe style, phone format and email', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'Марʼяна Бондар', channels: [phone('+380 67 123-45-67'), email('m@x.ua')] })
    await api.contacts.create({ name: 'Денис Кравчук' })

    for (const q of ['бондар мар’яна', "МАР'ЯНА", '(67)123', '0671234567', '380671234567', 'm@x']) {
      expect(names(await api.contacts.list({ q })), q).toEqual(['Марʼяна Бондар'])
    }
    expect(names(await api.contacts.list({ q: '100%' }))).toEqual([])
  })

  it('sorts names the Ukrainian way and pages through without gaps or repeats', async () => {
    const { api } = await testWorkspace(db)
    for (const name of ['Ярема', 'Іваненко', 'Ґудзь', 'Гнатюк', 'Єрмак', 'Гнатюк']) await api.contacts.create({ name })

    for (const sort of ['name', 'recent', 'created'] as const) {
      const seen: { id: string; name: string }[] = []
      let cursor: string | null | undefined
      do {
        const page = await api.contacts.list({ sort, limit: 2, cursor })
        seen.push(...page.items)
        cursor = page.nextCursor
      } while (cursor)

      expect(new Set(seen.map((c) => c.id)).size, sort).toBe(6)
      if (sort === 'name')
        expect(seen.map((c) => c.name)).toEqual(['Гнатюк', 'Гнатюк', 'Ґудзь', 'Єрмак', 'Іваненко', 'Ярема'])
      if (sort === 'created') expect(seen[0]?.name).toBe('Гнатюк')
    }
  })

  it('keeps search, phone and company in step on update', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({ name: 'Old Name', channels: [email('keep@x.ua')] })

    await api.contacts.update({ id, name: 'New Name' })
    expect(names(await api.contacts.list({ q: 'new keep@' }))).toEqual(['New Name'])

    await api.contacts.update({ id, channels: [phone('0501112233')] })
    expect(names(await api.contacts.list({ q: 'keep@' }))).toEqual([])
    expect(await api.contacts.duplicates({ phone: '+38 (050) 111-22-33' })).toEqual([{ id, name: 'New Name' }])
    expect(await api.contacts.duplicates({ phone: '+380501112233', excludeId: id })).toEqual([])
  })

  it('soft deletes and restores', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({ name: 'Назар' })

    await api.contacts.delete({ ids: [id] })
    expect(await api.contacts.count({})).toBe(0)
    await expect(api.contacts.get({ id })).rejects.toThrow('NOT_FOUND')

    await api.contacts.restore({ ids: [id] })
    expect(await api.contacts.count({})).toBe(1)
  })

  it('puts notes on the contact and company timelines', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({ name: 'Олена', companyName: 'Явір' })
    await api.contacts.addNote({ record: { contactId: id }, body: 'Бюджет погоджує директор' })
    const companyId = (await api.contacts.get({ id })).companyId as string

    const contactTimeline = await api.timeline.list({ record: { contactId: id } })
    expect(contactTimeline.items.map((a) => a.type)).toEqual(['note', 'created'])
    const note = contactTimeline.items[0]
    expect(note).toMatchObject({ noteBody: 'Бюджет погоджує директор', actorName: 'Олексій' })
    expect((await api.timeline.list({ record: { companyId } })).items.map((a) => a.type)).toContain('note')

    await api.timeline.deleteNote({ id: note?.noteId as string })
    expect((await api.timeline.list({ record: { contactId: id } })).items.map((a) => a.type)).toEqual(['created'])
  })

  it('reuses a typed company instead of duplicating it', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'A', companyName: 'Явір' })
    await api.contacts.create({ name: 'B', companyName: ' явір ' })
    await api.contacts.create({ name: 'C', companyName: 'Явірник' })
    expect((await api.companies.list({})).items.map((c) => [c.name, c.contactCount])).toEqual([
      ['Явір', 2],
      ['Явірник', 1],
    ])
  })

  it('finds the exact company when a longer name sharing its start is older', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'A', companyName: 'Явірник' })
    await api.contacts.create({ name: 'B', companyName: 'Явір' })
    await api.contacts.create({ name: 'C', companyName: 'явір' })
    expect(names(await api.companies.list({}))).toEqual(['Явір', 'Явірник'])
  })

  it('finds a company by its phone in local or international form', async () => {
    const { api } = await testWorkspace(db)
    const local = await api.companies.create({ name: 'Місцева', phone: '067 123-45-67' })
    await api.companies.create({ name: 'Міжнародна', phone: '+38 (050) 111 22 33' })
    for (const q of ['+380671234567', '0671234567']) {
      expect(
        (await api.companies.list({ q })).items.map((c) => c.id),
        q,
      ).toEqual([local.id])
    }
    expect(names(await api.companies.list({ q: '0501112233' }))).toEqual(['Міжнародна'])
  })

  it('never lets one workspace read or change another', async () => {
    const mine = await testWorkspace(db)
    const theirs = await testWorkspace(db, 'Софія')
    const { id } = await mine.api.contacts.create({
      name: 'Secret',
      companyName: 'Secret Co',
      channels: [email('s@x.ua')],
    })
    await mine.api.contacts.addNote({ record: { contactId: id }, body: 'private' })
    const companyId = (await mine.api.contacts.get({ id })).companyId as string
    const noteId = (await mine.api.timeline.list({ record: { contactId: id } })).items[0]?.noteId as string

    expect(await theirs.api.contacts.count({})).toBe(0)
    expect((await theirs.api.companies.list({})).items).toEqual([])
    expect(await theirs.api.contacts.duplicates({ email: 's@x.ua' })).toEqual([])
    expect((await theirs.api.timeline.list({ record: { contactId: id } })).items).toEqual([])
    await expect(theirs.api.contacts.get({ id })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.companies.get({ id: companyId })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.contacts.update({ id, name: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.contacts.addNote({ record: { contactId: id }, body: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.timeline.updateNote({ id: noteId, body: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.contacts.create({ name: 'x', companyId })).rejects.toThrow('UNKNOWN_COMPANY')
    await expect(theirs.api.contacts.create({ name: 'x', ownerId: mine.userId })).rejects.toThrow('UNKNOWN_OWNER')

    await theirs.api.contacts.delete({ ids: [id] })
    await theirs.api.contacts.assign({ ids: [id], ownerId: theirs.userId })
    expect((await mine.api.contacts.get({ id })).ownerId).toBe(mine.userId)
  })
})
