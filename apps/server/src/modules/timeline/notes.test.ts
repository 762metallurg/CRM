import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { createCallerFactory } from '../../platform/trpc.ts'
import { appRouter } from '../../router.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { createGoogle } from '../google/index.ts'
import { membership, user } from '../identity/index.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

describe('notes', () => {
  it('can be rewritten by their author only, and deleted by them or a workspace owner', async () => {
    const author = await testWorkspace(db)
    // Sign-up gives everyone a workspace of their own, so the second member is added by hand.
    const email = `${randomUUID()}@example.com`
    const [colleague] = await db.insert(user).values({ name: 'Софія', email }).returning({ id: user.id })
    if (!colleague) throw new Error('user insert returned no row')
    await db.insert(membership).values({ workspaceId: author.workspaceId, userId: colleague.id, role: 'member' })
    const teammate = createCallerFactory(appRouter)({
      db,
      messaging: author.messaging,
      google: createGoogle(db, loadConfig({}), author.messaging),
      user: { id: colleague.id, name: 'Софія', email },
      membership: { workspaceId: author.workspaceId, workspaceName: 'Shared', role: 'member', demo: false },
    })

    const { id } = await author.api.contacts.create({ name: 'Олена' })
    await author.api.contacts.addNote({ record: { contactId: id }, body: 'Мій запис' })
    const [entry] = (await teammate.timeline.list({ record: { contactId: id } })).items
    expect(entry).toMatchObject({ authorId: author.userId, noteBody: 'Мій запис' })
    const noteId = entry?.noteId as string

    await expect(teammate.timeline.updateNote({ id: noteId, body: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(teammate.timeline.deleteNote({ id: noteId })).rejects.toThrow('NOT_FOUND')
    await author.api.timeline.updateNote({ id: noteId, body: 'Оновлено' })
    expect((await teammate.timeline.list({ record: { contactId: id } })).items[0]?.noteBody).toBe('Оновлено')

    // The author here owns the workspace; the teammate is a member.
    await teammate.contacts.addNote({ record: { contactId: id }, body: 'Запис колеги' })
    const theirs = (await author.api.timeline.list({ record: { contactId: id } })).items[0]?.noteId as string
    const bodies = async () =>
      (await teammate.timeline.list({ record: { contactId: id } })).items.flatMap((a) => a.noteBody ?? [])
    await expect(author.api.timeline.updateNote({ id: theirs, body: 'x' })).rejects.toThrow('NOT_FOUND')
    await author.api.timeline.deleteNote({ id: theirs })
    expect(await bodies()).toEqual(['Оновлено'])
    await author.api.timeline.restoreNote({ id: theirs })
    expect(await bodies()).toEqual(['Запис колеги', 'Оновлено'])

    // Owning another workspace gives no say here.
    const stranger = await testWorkspace(db)
    await expect(stranger.api.timeline.deleteNote({ id: theirs })).rejects.toThrow('NOT_FOUND')
  })
})
