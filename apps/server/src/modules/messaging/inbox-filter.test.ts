import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { seedMailThread } from '../../test/seed-mail.ts'
import { testWorkspace } from '../../test/workspace.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

describe('the inbox by channel', () => {
  it('separates chats from mail threads, and carries the subject and addresses', async () => {
    const { api, workspaceId } = await testWorkspace(db)
    await api.integrations.enableSimulator()
    await api.conversations.simulate({ sender: { name: 'Назар' }, text: 'Добрий день' })
    await db.execute(sql`
      insert into integration_account (id, workspace_id, provider, external_id, name, webhook_secret)
      values (gen_random_uuid(), ${workspaceId}, 'google', ${`${workspaceId}@gmail.example`}, 'mail', '')`)
    const { id: contactId } = await api.contacts.create({ name: 'Ірина', channels: [] })
    const thread = await seedMailThread(db, {
      contactId,
      name: 'Ірина',
      address: 'iryna@irys.example',
      subject: 'Пропозиція',
      text: 'Добрий день!',
    })

    const names = async (filter: 'all' | 'telegram' | 'email') =>
      (await api.conversations.list({ filter })).items.map((chat) => chat.name).sort()
    expect(await names('all')).toEqual(['Ірина', 'Назар'])
    expect(await names('telegram')).toEqual(['Назар'])
    expect(await names('email')).toEqual(['Ірина'])

    expect(await api.conversations.get({ id: thread })).toMatchObject({ subject: 'Пропозиція', provider: 'google' })
    const { items } = await api.conversations.messages({ conversationId: thread })
    expect(items[0]).toMatchObject({ fromAddress: 'iryna@irys.example', toAddresses: ['inbox@gmail.example'] })
  })
})
