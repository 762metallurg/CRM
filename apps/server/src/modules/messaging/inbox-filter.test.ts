import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

describe('the inbox by channel', () => {
  it('separates chats from mail threads, and carries the subject and addresses', async () => {
    const { api } = await testWorkspace(db)
    await api.integrations.enableSimulator()
    await api.conversations.simulate({ sender: { name: 'Назар' }, text: 'Добрий день' })
    const { id: contactId } = await api.contacts.create({
      name: 'Ірина',
      channels: [{ kind: 'email', value: 'iryna@irys.example' }],
    })
    const { conversationId: thread } = await api.email.simulate({
      contactId,
      subject: 'Пропозиція',
      text: 'Добрий день!',
    })

    const names = async (filter: 'all' | 'telegram' | 'email') =>
      (await api.conversations.list({ filter })).items.map((chat) => chat.contactName ?? chat.name).sort()
    expect(await names('all')).toEqual(['Ірина', 'Назар'])
    expect(await names('telegram')).toEqual(['Назар'])
    expect(await names('email')).toEqual(['Ірина'])

    expect(await api.conversations.get({ id: thread })).toMatchObject({ subject: 'Пропозиція', provider: 'simulator' })
    const { items } = await api.conversations.messages({ conversationId: thread })
    expect(items[0]).toMatchObject({ fromAddress: 'iryna@irys.example', toAddresses: ['demo@nytka.example'] })
  })
})
