import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { createCallerFactory } from '../../platform/trpc.ts'
import { appRouter } from '../../router.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { membership, user } from '../identity/index.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

describe('notes', () => {
  it('can be changed by their author only', async () => {
    const author = await testWorkspace(db)
    // Sign-up gives everyone a workspace of their own, so the second member is added by hand.
    const email = `${randomUUID()}@example.com`
    const [colleague] = await db.insert(user).values({ name: 'Софія', email }).returning({ id: user.id })
    if (!colleague) throw new Error('user insert returned no row')
    await db.insert(membership).values({ workspaceId: author.workspaceId, userId: colleague.id, role: 'member' })
    const teammate = createCallerFactory(appRouter)({
      db,
      user: { id: colleague.id, name: 'Софія', email },
      membership: { workspaceId: author.workspaceId, workspaceName: 'Shared', role: 'member' },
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
  })
})
