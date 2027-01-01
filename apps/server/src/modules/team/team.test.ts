import { eq, sql } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { createCallerFactory } from '../../platform/trpc.ts'
import { appRouter } from '../../router.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testMember, testWorkspace } from '../../test/workspace.ts'
import { createGoogle } from '../google/index.ts'
import { ensureMembership } from '../identity/index.ts'
import { invite, session, workspace } from '../identity/schema.ts'
import { createMessaging } from '../messaging/index.ts'

const db = createDb(testDatabaseUrl())
afterAll(async () => {
  await db.$client.end()
})

/** Every procedure of the app by who may call it. A new one has to be put into a list before this passes. */
const ownerOnly = [
  'team.overview',
  'team.invite',
  'team.revokeInvite',
  'team.remove',
  'integrations.connectTelegram',
  'integrations.enableSimulator',
  'integrations.disconnect',
  'google.syncNow',
  'google.disconnect',
  'conversations.simulate',
  'email.simulate',
  'pipelines.create',
  'pipelines.rename',
  'pipelines.delete',
  'pipelines.restore',
  'pipelines.addStage',
  'pipelines.updateStage',
  'pipelines.reorderStages',
  'pipelines.deleteStage',
  'contacts.import',
  'contacts.export',
  'contacts.shareChannel',
  ...['create', 'update', 'setEnabled', 'delete', 'restore'].map((name) => `automation.${name}`),
]
const forEveryone = ['team.inviteInfo']
const forTheTeam = [
  'assistant.chats',
  'assistant.messages',
  'automation.list',
  'automation.runs',
  'reports.get',
  'identity.members',
  'identity.me',
  'team.accept',
  'integrations.list',
  'google.status',
  'conversations.list',
  'conversations.get',
  'conversations.counts',
  'conversations.messages',
  'conversations.send',
  'conversations.retry',
  'conversations.markRead',
  'conversations.link',
  'conversations.unlink',
  'conversations.createContact',
  'email.send',
  'calendar.list',
  'calendar.upcoming',
  'search.global',
  'timeline.list',
  'timeline.updateNote',
  'timeline.deleteNote',
  'timeline.restoreNote',
  'pipelines.list',
  'pipelines.ensure',
  ...['board', 'list', 'get', 'create', 'update', 'move', 'setStatus', 'addContact', 'removeContact'].map(
    (name) => `deals.${name}`,
  ),
  ...['addNote', 'delete', 'restore', 'assign'].map((name) => `deals.${name}`),
  ...['list', 'get', 'create', 'update', 'setDone', 'delete', 'restore'].map((name) => `tasks.${name}`),
  ...['list', 'count', 'get', 'create', 'update', 'addChannel', 'updateChannel', 'removeChannel'].map(
    (name) => `contacts.${name}`,
  ),
  ...['restoreChannel', 'delete', 'restore', 'assign', 'duplicates', 'addNote'].map((name) => `contacts.${name}`),
  ...['list', 'get', 'create', 'update', 'delete', 'restore'].map((name) => `companies.${name}`),
]

type Caller = Awaited<ReturnType<typeof testWorkspace>>['api']
const call = (api: object, path: string, input?: unknown) => {
  const [group, name] = path.split('.') as [string, string]
  const groups = api as Record<string, Record<string, (input: unknown) => Promise<unknown>>>
  return groups[group]?.[name]?.(input) as Promise<unknown>
}

const stages = [{ name: 'Новий', probability: 10 }]

/** A new person, who has been nowhere but their own empty workspace. */
const newcomer = () => testWorkspace(db, 'Тарас')

async function invited(owner: Awaited<ReturnType<typeof testWorkspace>>, email: string) {
  return owner.api.team.invite({ email })
}

/** The same person, as their next request sees them. */
async function again(person: { userId: string; email: string }) {
  const account = { id: person.userId, name: 'Тарас', email: person.email }
  const messaging = createMessaging(loadConfig({}))
  return createCallerFactory(appRouter)({
    db,
    messaging,
    google: createGoogle(db, loadConfig({}), messaging),
    user: account,
    membership: await ensureMembership(db, account),
  })
}

describe('who may call what', () => {
  it('has every procedure in exactly one list', () => {
    const all = Object.keys(appRouter._def.procedures).sort()
    expect([...ownerOnly, ...forEveryone, ...forTheTeam].sort()).toEqual(all)
  })

  it('refuses a member what is the owner alone to do', async () => {
    const owner = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    for (const path of ownerOnly) {
      await expect(call(member.api, path, {}), path).rejects.toMatchObject({ code: 'FORBIDDEN' })
    }
  })

  it('refuses a visitor everything but looking at an invitation', async () => {
    const messaging = createMessaging(loadConfig({}))
    const visitor = createCallerFactory(appRouter)({
      db,
      messaging,
      google: createGoogle(db, loadConfig({}), messaging),
      user: null,
      membership: null,
    })
    for (const path of [...ownerOnly, ...forTheTeam]) {
      await expect(call(visitor, path, {}), path).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    }
    await expect(visitor.team.inviteInfo({ token: 'nothing' })).resolves.toEqual({ status: 'unknown' })
  })

  it('lets a member work with the records of the workspace', async () => {
    const owner = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    const { id } = await owner.api.contacts.create({ name: 'Ірина' })
    await member.api.contacts.update({ id, name: 'Ірина Коваль' })
    await member.api.contacts.assign({ ids: [id], ownerId: member.userId })
    await expect(owner.api.contacts.get({ id })).resolves.toMatchObject({
      name: 'Ірина Коваль',
      ownerId: member.userId,
    })
    expect((await member.api.identity.members()).map((one) => one.id).sort()).toEqual(
      [owner.userId, member.userId].sort(),
    )
    // The first pipeline is theirs to make if nobody has yet, as work cannot start without one.
    await member.api.pipelines.ensure({ name: 'Продажі', stages })
    await expect(member.api.pipelines.list()).resolves.toHaveLength(1)
  })

  it('does not let a member bring back a deleted pipeline by restoring its deal', async () => {
    const owner = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    await owner.api.pipelines.ensure({ name: 'Перша', stages })
    const second = await owner.api.pipelines.create({ name: 'Друга', stages })
    const list = await owner.api.pipelines.list()
    const stageId = list.find((one) => one.id === second.id)?.stages[0]?.id as string
    const { id } = await owner.api.deals.create({ title: 'Угода', stageId })
    await owner.api.deals.delete({ ids: [id] })
    await owner.api.pipelines.delete({ id: second.id })
    await expect(member.api.deals.restore({ ids: [id] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await owner.api.deals.restore({ ids: [id] })
    await expect(owner.api.pipelines.list()).resolves.toHaveLength(2)
  })
})

describe('invitations', () => {
  it('makes the invited person a member, and removes the empty workspace they had', async () => {
    const owner = await testWorkspace(db)
    await owner.api.contacts.create({ name: 'Ірина' })
    const taras = await newcomer()
    const { token } = await invited(owner, taras.email.toUpperCase())

    await expect(taras.api.team.inviteInfo({ token })).resolves.toEqual({
      status: 'ok',
      email: taras.email,
      workspaceName: 'Олексій',
    })
    await taras.api.team.accept({ token })
    const api = await again(taras)
    await expect(api.identity.me()).resolves.toMatchObject({ role: 'member', workspace: { id: owner.workspaceId } })
    expect((await api.contacts.list({})).items.map((one) => one.name)).toEqual(['Ірина'])
    await expect(db.select().from(workspace).where(eq(workspace.id, taras.workspaceId))).resolves.toEqual([])

    // A second press of the button changes nothing.
    await api.team.accept({ token })
    await expect(api.team.inviteInfo({ token })).resolves.toEqual({ status: 'used' })
  })

  it('keeps only the hash of the token', async () => {
    const owner = await testWorkspace(db)
    const { token, id } = await invited(owner, 'hash@example.com')
    const [row] = await db.select().from(invite).where(eq(invite.id, id))
    expect(token).toMatch(/^[\w-]{43}$/)
    expect(JSON.stringify(row)).not.toContain(token)
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('works for the invited address alone', async () => {
    const owner = await testWorkspace(db)
    const taras = await newcomer()
    const { token } = await invited(owner, 'someone-else@example.com')
    await expect(taras.api.team.accept({ token })).rejects.toThrow('WRONG_EMAIL')
    await expect(taras.api.identity.me()).resolves.toMatchObject({ role: 'owner' })
  })

  it('expires after seven days', async () => {
    const owner = await testWorkspace(db)
    const taras = await newcomer()
    const { token, expiresAt, id } = await invited(owner, taras.email)
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(6.99 * 86_400_000)
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(7 * 86_400_000)
    await db
      .update(invite)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invite.id, id))
    await expect(taras.api.team.inviteInfo({ token })).resolves.toEqual({ status: 'expired' })
    await expect(taras.api.team.accept({ token })).rejects.toThrow('INVITE_EXPIRED')
    await expect(owner.api.team.overview()).resolves.toMatchObject({ invites: [] })
  })

  it('can be revoked, and is replaced by inviting again', async () => {
    const owner = await testWorkspace(db)
    const taras = await newcomer()
    const first = await invited(owner, taras.email)
    const second = await invited(owner, taras.email)
    await expect(taras.api.team.accept({ token: first.token })).rejects.toThrow('INVITE_REVOKED')
    await expect(owner.api.team.overview()).resolves.toMatchObject({ invites: [{ id: second.id }] })
    await owner.api.team.revokeInvite({ id: second.id })
    await expect(taras.api.team.accept({ token: second.token })).rejects.toThrow('INVITE_REVOKED')
  })

  it('is not made for somebody who is in the team already', async () => {
    const owner = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    await expect(invited(owner, member.email)).rejects.toThrow('ALREADY_MEMBER')
    await expect(invited(owner, owner.email)).rejects.toThrow('ALREADY_MEMBER')
  })

  it.each([
    ['a contact', (api: Caller) => api.contacts.create({ name: 'Свій' })],
    ['a company', (api: Caller) => api.companies.create({ name: 'Своя' })],
    ['a task', (api: Caller) => api.tasks.create({ title: 'Своя' })],
    ['a connected account', (api: Caller) => api.integrations.enableSimulator()],
  ])('never removes a workspace that holds %s', async (_name, fill) => {
    const owner = await testWorkspace(db)
    const taras = await newcomer()
    await fill(taras.api)
    const { token } = await invited(owner, taras.email)
    await expect(taras.api.team.accept({ token })).rejects.toThrow('HAS_DATA')
    await expect((await again(taras)).identity.me()).resolves.toMatchObject({
      role: 'owner',
      workspace: { id: taras.workspaceId },
    })
  })

  it('leaves alone somebody who has a team, or is in one', async () => {
    const owner = await testWorkspace(db)
    const lead = await newcomer()
    const theirs = await testMember(db, lead.workspaceId)
    const toLead = await invited(owner, lead.email)
    await expect(lead.api.team.accept({ token: toLead.token })).rejects.toThrow('HAS_TEAM')
    const toMember = await invited(owner, theirs.email)
    await expect(theirs.api.team.accept({ token: toMember.token })).rejects.toThrow('IN_ANOTHER_TEAM')
  })

  it('is out of reach of another workspace', async () => {
    const owner = await testWorkspace(db)
    const other = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    const { id } = await invited(owner, 'pending@example.com')

    await expect(other.api.team.overview()).resolves.toMatchObject({ invites: [], members: [{ id: other.userId }] })
    await expect(other.api.team.revokeInvite({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(other.api.team.remove({ userId: member.userId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(owner.api.team.overview()).resolves.toMatchObject({ invites: [{ id }] })
  })
})

describe('removing a member', () => {
  it('signs them out and gives the owner what was theirs, history kept', async () => {
    const owner = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    await db
      .insert(session)
      .values({ userId: member.userId, token: member.userId, expiresAt: new Date(Date.now() + 86_400_000) })
    await member.api.pipelines.ensure({ name: 'Продажі', stages })
    const stageId = (await member.api.pipelines.list())[0]?.stages[0]?.id as string
    const company = await member.api.companies.create({ name: 'Ромашка' })
    const contact = await member.api.contacts.create({ name: 'Ірина', companyId: company.id })
    const deleted = await member.api.contacts.create({ name: 'Видалений' })
    await member.api.contacts.delete({ ids: [deleted.id] })
    const deal = await member.api.deals.create({ title: 'Угода', stageId })
    const task = await member.api.tasks.create({ title: 'Подзвонити', contactId: contact.id })
    await member.api.contacts.addNote({ record: { contactId: contact.id }, body: 'Нотатка' })
    const ended = vi.fn()
    owner.messaging.events.hold(owner.workspaceId, member.userId, ended)

    await owner.api.team.remove({ userId: member.userId })

    expect(ended).toHaveBeenCalledOnce()
    await expect(db.select().from(session).where(eq(session.userId, member.userId))).resolves.toEqual([])
    const mine = { ownerId: owner.userId }
    await expect(owner.api.companies.get({ id: company.id })).resolves.toMatchObject(mine)
    await expect(owner.api.contacts.get({ id: contact.id })).resolves.toMatchObject(mine)
    await owner.api.contacts.restore({ ids: [deleted.id] })
    await expect(owner.api.contacts.get({ id: deleted.id })).resolves.toMatchObject(mine)
    await expect(owner.api.deals.get({ id: deal.id })).resolves.toMatchObject(mine)
    await expect(owner.api.tasks.get({ id: task.id })).resolves.toMatchObject({ assigneeId: owner.userId })
    const timeline = await owner.api.timeline.list({ record: { contactId: contact.id } })
    expect(timeline.items.map((item) => item.actorName)).toContain('Софія')
    await expect(owner.api.identity.members()).resolves.toHaveLength(1)
    await expect(owner.api.contacts.assign({ ids: [contact.id], ownerId: member.userId })).rejects.toThrow(
      'UNKNOWN_OWNER',
    )
    // Signing in again, they start afresh somewhere of their own.
    const { workspaceId, role } = await ensureMembership(db, { id: member.userId, name: 'Софія' })
    expect(role).toBe('owner')
    expect(workspaceId).not.toBe(owner.workspaceId)
  })

  it('leaves nothing to someone removed while they were still adding it', async () => {
    const owner = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    await owner.api.pipelines.ensure({ name: 'Продажі', stages })
    const stageId = (await owner.api.pipelines.list())[0]?.stages[0]?.id as string
    await owner.api.team.remove({ userId: member.userId })
    // Their request was let in before the removal, and writes after it.
    for (const write of [
      () => member.api.contacts.create({ name: 'Пізно' }),
      () => member.api.companies.create({ name: 'Пізно' }),
      () => member.api.deals.create({ title: 'Пізно', stageId }),
      () => member.api.tasks.create({ title: 'Пізно' }),
    ]) {
      await expect(write()).rejects.toThrow('UNKNOWN_OWNER')
    }
  })

  it('takes the membership before the row when giving a record to a member, as a removal does', async () => {
    const owner = await testWorkspace(db)
    const member = await testMember(db, owner.workspaceId)
    const { id } = await owner.api.contacts.create({ name: 'Ірина' })
    let update: Promise<unknown> | undefined
    await db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from membership where user_id = ${member.userId} for update`)
      update = owner.api.contacts.update({ id, ownerId: member.userId })
      await new Promise((resolve) => setTimeout(resolve, 300))
      // Waiting for the membership, it must not be holding the contact, or the two would deadlock.
      await tx.execute(sql`select 1 from contact where id = ${id} for update nowait`)
    })
    await update
    await expect(owner.api.contacts.get({ id })).resolves.toMatchObject({ ownerId: member.userId })
  })

  it('cannot remove the owner', async () => {
    const owner = await testWorkspace(db)
    await expect(owner.api.team.remove({ userId: owner.userId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
