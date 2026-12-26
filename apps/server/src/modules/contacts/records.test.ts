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

    const [kept] = (await api.contacts.get({ id })).channels
    await api.contacts.removeChannel({ contactId: id, channelId: kept?.id as string })
    await api.contacts.addChannel({ contactId: id, kind: 'phone', value: '0501112233' })
    expect(names(await api.contacts.list({ q: 'keep@' }))).toEqual([])
    expect(await api.contacts.duplicates({ phone: '+38 (050) 111-22-33' })).toEqual([{ id, name: 'New Name' }])
    expect(await api.contacts.duplicates({ phone: '+380501112233', excludeId: id })).toEqual([])
  })

  it('changes one channel without touching what someone else changed', async () => {
    const { api } = await testWorkspace(db)
    const { id: contactId } = await api.contacts.create({ name: 'Олена', channels: [phone('0671111111')] })
    const channels = async () => (await api.contacts.get({ id: contactId })).channels
    // Two editors both saw only the first phone.
    const [first] = await channels()
    const channelId = first?.id as string
    await api.contacts.addChannel({ contactId, kind: 'phone', value: '0672222222' })
    await api.contacts.updateChannel({ contactId, channelId, value: '0673333333' })
    expect((await channels()).map((c) => c.value)).toEqual(['0673333333', '0672222222'])

    // Removing the primary promotes the next one; Undo puts it back in front, once.
    const removed = await api.contacts.removeChannel({ contactId, channelId })
    expect(removed).toEqual({ kind: 'phone', value: '0673333333', primary: true, vouched: true })
    if (!removed) return
    expect((await api.contacts.list({})).items[0]?.phone).toBe('0672222222')
    expect(await api.contacts.removeChannel({ contactId, channelId })).toBeNull()
    for (let i = 0; i < 2; i++) await api.contacts.restoreChannel({ contactId, channelId, ...removed })
    expect((await channels()).map((c) => c.value)).toEqual(['0673333333', '0672222222'])
    expect((await api.contacts.list({})).items[0]?.phone).toBe('0673333333')

    await expect(api.contacts.updateChannel({ contactId, channelId: crypto.randomUUID(), value: 'x' })).rejects.toThrow(
      'NOT_FOUND',
    )
    const stranger = await testWorkspace(db)
    await expect(stranger.api.contacts.removeChannel({ contactId, channelId })).rejects.toThrow('NOT_FOUND')
  })

  it('accepts a repeated Undo on a contact with no room for another channel', async () => {
    const { api } = await testWorkspace(db)
    const channels = Array.from({ length: 20 }, (_, i) => phone(`06700000${String(i).padStart(2, '0')}`))
    const { id: contactId } = await api.contacts.create({ name: 'Олена', channels })
    const channelId = (await api.contacts.get({ id: contactId })).channels[0]?.id as string
    const removed = await api.contacts.removeChannel({ contactId, channelId })
    if (!removed) throw new Error('nothing was removed')
    for (let i = 0; i < 2; i++) await api.contacts.restoreChannel({ contactId, channelId, ...removed })
    expect((await api.contacts.get({ id: contactId })).channels).toHaveLength(20)
  })

  it('refuses a value that is not what its kind says', async () => {
    const { api } = await testWorkspace(db)
    const { id: contactId } = await api.contacts.create({ name: 'Олена', channels: [email('a@x.ua')] })
    const bad = [email('не пошта'), phone('12'), phone('3,80671E+11'), { kind: 'telegram' as const, value: 'a b' }]
    for (const channel of bad) {
      await expect(api.contacts.create({ name: 'x', channels: [channel] }), channel.value).rejects.toThrow()
      await expect(api.contacts.addChannel({ contactId, ...channel }), channel.value).rejects.toThrow()
    }
    const [current] = (await api.contacts.get({ id: contactId })).channels
    await expect(
      api.contacts.updateChannel({ contactId, channelId: current?.id as string, value: 'не пошта' }),
    ).rejects.toThrow('INVALID_CHANNEL')
    await expect(api.companies.create({ name: 'a\u0000b' })).rejects.toThrow('invalid_format')
    await expect(api.contacts.list({ q: '\u0000' })).rejects.toThrow('invalid_format')
  })

  it('gives a company only to a member of its workspace', async () => {
    const mine = await testWorkspace(db)
    const theirs = await testWorkspace(db, 'Чужий')
    const { id } = await mine.api.companies.create({ name: 'Явір' })
    for (const ownerId of [theirs.userId, crypto.randomUUID()]) {
      await expect(mine.api.companies.create({ name: 'X', ownerId })).rejects.toThrow('UNKNOWN_OWNER')
      await expect(mine.api.companies.update({ id, ownerId })).rejects.toThrow('UNKNOWN_OWNER')
    }
    expect((await mine.api.companies.get({ id })).ownerName).toBe('Олексій')
    expect((await mine.api.companies.list({})).items).toHaveLength(1)
    await mine.api.companies.update({ id, ownerId: null })
  })

  it('finds "@name" in the list as it does in global search', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'Олена', channels: [{ kind: 'telegram', value: '@olenka' }] })
    expect(names(await api.contacts.list({ q: '@olenka' }))).toEqual(['Олена'])
  })

  it('reuses a typed company on update', async () => {
    const { api } = await testWorkspace(db)
    const { id: companyId } = await api.companies.create({ name: 'Явір' })
    const { id } = await api.contacts.create({ name: 'Олена' })
    await api.contacts.update({ id, companyName: ' явір ' })
    expect((await api.contacts.get({ id })).companyId).toBe(companyId)
    expect((await api.companies.list({})).items).toHaveLength(1)
    await api.contacts.update({ id, companyName: null })
    expect((await api.contacts.get({ id })).companyName).toBeNull()
  })

  it('takes a deleted contact’s notes off the company timeline', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({ name: 'Олена', companyName: 'Явір' })
    const companyId = (await api.contacts.get({ id })).companyId as string
    await api.contacts.addNote({ record: { contactId: id }, body: 'приватне' })
    await api.contacts.addNote({ record: { companyId }, body: 'загальне' })
    const entries = async () => (await api.timeline.list({ record: { companyId } })).items
    const notes = async () => (await entries()).flatMap((a) => a.noteBody ?? [])
    expect((await entries())[1]).toMatchObject({ noteBody: 'приватне', contactName: 'Олена' })

    await api.contacts.delete({ ids: [id] })
    expect(await notes()).toEqual(['загальне'])
    await api.contacts.restore({ ids: [id] })
    expect(await notes()).toEqual(['загальне', 'приватне'])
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
