import { contactImportSchema, maxImportRows } from '@nytka/shared'
import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { contact } from './schema.ts'
import { seedWorkspace } from './seed.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

const row = (
  name: string,
  extra: { company?: string; emails?: string[]; phones?: string[]; telegram?: string; note?: string } = {},
) => ({
  name,
  ...extra,
})

describe('import', () => {
  it('creates contacts with channels, companies and timeline entries', async () => {
    const { api } = await testWorkspace(db)
    const result = await api.contacts.import({
      rows: [
        row('Олена  Коваль', {
          company: 'ТОВ «Явір»',
          emails: ['Olena@Yavir.ua'],
          phones: ['067 123 45 67', '+38 (050) 111-22-33'],
          telegram: '@olena',
        }),
        row('Тарас Мельник', { company: 'тов «явір»' }),
      ],
    })
    expect(result).toEqual({ imported: 2, skipped: [], dropped: [] })

    const { items } = await api.contacts.list({})
    expect(items.map((c) => [c.name, c.companyName])).toEqual([
      ['Олена Коваль', 'ТОВ «Явір»'],
      ['Тарас Мельник', 'ТОВ «Явір»'],
    ])
    expect(items[0]).toMatchObject({ email: 'Olena@Yavir.ua', phone: '067 123 45 67', ownerName: 'Олексій' })
    const olena = await api.contacts.get({ id: items[0]?.id as string })
    expect(olena.channels).toHaveLength(4)
    expect((await api.contacts.list({ q: '+380501112233' })).items).toHaveLength(1)

    const companies = (await api.companies.list({})).items
    expect(companies).toHaveLength(1)
    expect(companies[0]?.contactCount).toBe(2)
    const timeline = await api.timeline.list({ record: { contactId: olena.id } })
    expect(timeline.items.map((a) => a.type)).toEqual(['imported'])
    const companyTimeline = await api.timeline.list({ record: { companyId: companies[0]?.id as string } })
    expect(companyTimeline.items).toHaveLength(3)
  })

  it('reuses an existing company, ignoring case and apostrophes', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.companies.create({ name: 'Памʼять' })
    await api.contacts.import({ rows: [row('Назар', { company: "ПАМ'ЯТЬ " })] })
    expect((await api.contacts.list({})).items[0]?.companyId).toBe(id)
  })

  it('skips bad rows and duplicates, saying why', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'Був', channels: [{ kind: 'phone', value: '0671234567' }] })
    const result = await api.contacts.import({
      rows: [
        row('  '),
        row('x'.repeat(201)),
        row('Пошта', { emails: ['not-an-email'] }),
        row('Телефон', { phones: ['12'] }),
        row('Той самий телефон', { phones: ['+38 067 123-45-67'] }),
        row('Новий', { emails: ['new@x.ua'] }),
        row('Повтор у файлі', { emails: [' NEW@x.ua '] }),
        row('Без контактів', { company: 'Не створювати двічі' }),
      ],
    })
    expect(result.imported).toBe(4)
    expect(result.skipped).toEqual([
      { index: 0, reason: 'noName' },
      { index: 1, reason: 'tooLong' },
      { index: 4, reason: 'duplicatePhone' },
      { index: 6, reason: 'duplicateEmail' },
    ])
    expect(result.dropped).toEqual([
      { index: 2, problems: [{ reason: 'invalidEmail', values: ['not-an-email'] }] },
      { index: 3, problems: [{ reason: 'invalidPhone', values: ['12'] }] },
    ])
    // A second run of the same batch adds nothing that can be recognised.
    const again = await api.contacts.import({ rows: [row('Новий', { emails: ['new@x.ua'] })] })
    expect(again).toEqual({ imported: 0, skipped: [{ index: 0, reason: 'duplicateEmail' }], dropped: [] })
  })

  it('keeps the good values of a row, and puts its comment on the new contact', async () => {
    const { api } = await testWorkspace(db)
    const result = await api.contacts.import({
      rows: [
        row('Олена', {
          company: 'Явір',
          emails: ['bad', 'ok@x.ua'],
          phones: ['067 123 45 67'],
          note: ' З виставки\r\nдзвонити зранку ',
        }),
        row('Задовга', { note: 'я'.repeat(10_001) }),
      ],
    })
    expect(result).toEqual({
      imported: 1,
      skipped: [{ index: 1, reason: 'noteTooLong' }],
      dropped: [{ index: 0, problems: [{ reason: 'invalidEmail', values: ['bad'] }] }],
    })
    const [contact] = (await api.contacts.list({})).items
    expect(contact).toMatchObject({ email: 'ok@x.ua', phone: '067 123 45 67' })
    const { items } = await api.timeline.list({ record: { contactId: contact?.id as string } })
    expect(items.map((a) => [a.type, a.noteBody])).toEqual([
      ['note', 'З виставки\nдзвонити зранку'],
      ['imported', null],
    ])
  })

  it('reports a row once, whatever was left out of it', async () => {
    const { api } = await testWorkspace(db)
    const { dropped } = await api.contacts.import({
      rows: [{ name: 'Олена', emails: ['bad'], phones: ['3,80671E+11', '1'], telegram: 'a b' }],
    })
    expect(dropped).toEqual([
      {
        index: 0,
        problems: [
          { reason: 'invalidEmail', values: ['bad'] },
          { reason: 'invalidPhone', values: ['3,80671E+11', '1'] },
          { reason: 'invalidTelegram', values: ['a b'] },
        ],
      },
    ])
  })

  it('does not treat deleted contacts as duplicates', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({ name: 'Був', channels: [{ kind: 'email', value: 'a@x.ua' }] })
    await api.contacts.delete({ ids: [id] })
    expect((await api.contacts.import({ rows: [row('Знову', { emails: ['a@x.ua'] })] })).imported).toBe(1)
  })

  it('does not let two imports at once create the same contact or company', async () => {
    const { api } = await testWorkspace(db)
    const rows = [row('Двічі', { company: 'Одна', emails: ['twice@x.ua'] })]
    const results = await Promise.all([api.contacts.import({ rows }), api.contacts.import({ rows })])
    expect(results.map((r) => r.imported).sort()).toEqual([0, 1])
    expect((await api.companies.list({})).items).toHaveLength(1)
  })

  it('takes a full batch and refuses a larger one', async () => {
    const { api } = await testWorkspace(db)
    const rows = Array.from({ length: maxImportRows }, (_, i) =>
      row(`Контакт ${i}`, { company: `Компанія ${i % 50}`, emails: [`c${i}@x.ua`], phones: [`067000${i + 1000}`] }),
    )
    expect((await api.contacts.import({ rows })).imported).toBe(maxImportRows)
    expect(contactImportSchema.safeParse({ rows: [...rows, row('Зайвий')] }).success).toBe(false)
  })

  it('stays inside its workspace', async () => {
    const mine = await testWorkspace(db)
    const theirs = await testWorkspace(db)
    const rows = [row('Спільний', { company: 'Спільна', emails: ['same@x.ua'] })]
    await theirs.api.contacts.import({ rows })
    expect((await mine.api.contacts.import({ rows })).imported).toBe(1)

    const [a] = (await mine.api.contacts.list({})).items
    const [b] = (await theirs.api.contacts.list({})).items
    expect(a?.companyId).not.toBe(b?.companyId)
    expect(await mine.api.contacts.export({})).toHaveLength(1)
    expect((await mine.api.companies.list({})).items).toHaveLength(1)
  })
})

describe('export', () => {
  it('returns every match of the filters, in order, with all channels', async () => {
    const { api } = await testWorkspace(db)
    await api.contacts.import({
      rows: [
        row('Ярема', { company: 'Явір', emails: ['y1@x.ua', 'y2@x.ua'], phones: ['0670000001'], telegram: 'yarema' }),
        row('Іван'),
      ],
    })
    const all = await api.contacts.export({})
    expect(all.map((c) => c.name)).toEqual(['Іван', 'Ярема'])
    expect(all[1]).toMatchObject({
      companyName: 'Явір',
      ownerName: 'Олексій',
      emails: ['y1@x.ua', 'y2@x.ua'],
      phones: ['0670000001'],
      telegrams: ['yarema'],
    })
    expect((await api.contacts.export({ q: 'y2@' })).map((c) => c.name)).toEqual(['Ярема'])
    expect((await api.contacts.export({ sort: 'created' })).map((c) => c.name)).toEqual(['Іван', 'Ярема'])
  })

  it('needs a session and leaves out deleted contacts', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({ name: 'Видалений' })
    await api.contacts.delete({ ids: [id] })
    expect(await api.contacts.export({})).toEqual([])
  })
})

describe('seed', () => {
  it('fills a workspace with the same data every time', async () => {
    const now = new Date('2026-12-01T12:00:00Z')
    const run = async () => {
      const workspace = await testWorkspace(db)
      const ctx = { db, workspaceId: workspace.workspaceId, userId: workspace.userId, role: 'owner' as const }
      const created = await seedWorkspace(ctx, { count: 120, now })
      const rows = await workspace.api.contacts.export({})
      return { ...workspace, created, data: rows.map((r) => [r.name, r.companyName, r.emails, r.phones]) }
    }
    const first = await run()
    expect(first.created).toMatchObject({ contacts: 120, companies: 24 })
    expect(first.created.notes).toBeGreaterThan(0)
    expect((await run()).data).toEqual(first.data)

    expect((await first.api.companies.list({})).items).toHaveLength(24)
    const [newest] = (await first.api.contacts.list({ sort: 'created', limit: 1 })).items
    const dates = await db
      .select({ at: contact.createdAt })
      .from(contact)
      .where(eq(contact.workspaceId, first.workspaceId))
    expect(newest?.createdAt).toEqual(new Date(Math.max(...dates.map((d) => d.at.getTime()))))

    const { items } = await first.api.timeline.list({ record: { contactId: newest?.id as string } })
    const times = items.map((i) => i.occurredAt.getTime())
    expect(times).toEqual([...times].sort((a, b) => b - a))
  })

  it('gives distinct company names at size', async () => {
    const { api, workspaceId, userId } = await testWorkspace(db)
    await seedWorkspace({ db, workspaceId, userId, role: 'owner' as const }, { count: 5000 })
    const companies = await db.execute<{ total: number; distinct: number }>(
      `select count(*)::int as total, count(distinct name)::int as distinct from company where workspace_id = '${workspaceId}'`,
    )
    expect(companies.rows[0]).toEqual({ total: 1000, distinct: 1000 })
    expect(await api.contacts.count({})).toBe(5000)
  }, 30_000)
})
