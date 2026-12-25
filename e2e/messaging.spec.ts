import { expect, test } from '@playwright/test'
import { post, signUp } from './helpers.ts'

// Through the real server, so that the job queue and the live stream take part.
test('a message arrives live, and a reply is sent by the queue', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  const call = async (path: string, input: unknown = {}) => {
    const response = await post(page, `/trpc/${path}`, input)
    expect(response.ok(), path).toBe(true)
    return (await response.json()).result.data
  }
  await call('integrations.enableSimulator')

  const event = page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const stream = new EventSource('/events')
        stream.onopen = () => document.body.setAttribute('data-live', '')
        stream.onmessage = (message) => {
          stream.close()
          resolve(message.data)
        }
      }),
  )
  await expect(page.locator('body[data-live]')).toBeAttached()
  await call('conversations.simulate', { sender: { name: 'Назар' }, text: 'Добрий день' })
  expect(JSON.parse(await event)).toMatchObject({ type: 'conversation' })

  const conversations = async () => {
    const response = await page.request.get('/trpc/conversations.list?input=%7B%7D')
    return (await response.json()).result.data.items
  }
  const [chat] = await conversations()
  await call('conversations.send', { conversationId: chat.id, text: 'Вітаю' })
  await expect
    .poll(async () => {
      const input = encodeURIComponent(JSON.stringify({ conversationId: chat.id }))
      const response = await page.request.get(`/trpc/conversations.messages?input=${input}`)
      return (await response.json()).result.data.items[0].status
    })
    .toBe('sent')
})
