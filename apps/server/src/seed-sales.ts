// Sample deals and tasks on top of the sample contacts. Goes through the API, so history and timelines match.

import type { Context } from './platform/trpc.ts'
import { createCallerFactory } from './platform/trpc.ts'
import { appRouter } from './router.ts'

const stages = [
  { name: 'Нові', probability: 10 },
  { name: 'Кваліфіковані', probability: 30 },
  { name: 'Пропозиція', probability: 50 },
  { name: 'Перемовини', probability: 70 },
]
const deals = ['Лендинг', 'Інтернет-магазин', 'Редизайн сайту', 'Бот для запису', 'SEO на 3 місяці', 'CRM для відділу']
const tasks = [
  'Передзвонити',
  'Надіслати пропозицію',
  'Узгодити договір',
  'Підготувати кошторис',
  'Написати в Telegram',
]

const day = 86_400_000

export async function seedSales(context: Context) {
  const api = createCallerFactory(appRouter)(context)
  await api.pipelines.ensure({ name: 'Основна воронка', stages })
  const [pipeline] = await api.pipelines.list()
  if (!pipeline) throw new Error('pipeline missing')
  const contacts = (await api.contacts.list({ sort: 'recent', limit: 36 })).items
  const date = (offset: number) => new Date(Date.now() + offset * day).toISOString().slice(0, 10)

  let taskCount = 0
  for (const [i, contact] of contacts.entries()) {
    const stage = pipeline.stages[i % pipeline.stages.length] as (typeof pipeline.stages)[number]
    const first = pipeline.stages[0] as typeof stage
    const { id } = await api.deals.create({
      title: deals[i % deals.length] as string,
      stageId: first.id,
      amount: (12 + ((i * 17) % 130)) * 1000_00,
      contactIds: [contact.id],
      expectedCloseOn: date((i % 40) - 5),
    })
    if (stage.id !== first.id) await api.deals.move({ id, stageId: stage.id })
    if (i % 9 === 4) await api.deals.setStatus({ id, status: 'won' })
    else if (i % 11 === 7) await api.deals.setStatus({ id, status: 'lost', lostReason: 'Обрали інших' })
    // Every fourth deal is left without a next step, so that the warning has something to show.
    else if (i % 4 !== 3) {
      const on = date((i % 9) - 2)
      await api.tasks.create({
        title: tasks[i % tasks.length] as string,
        dealId: id,
        contactId: contact.id,
        due: { on, at: i % 3 === 0 ? null : `${on}T${String(7 + (i % 9)).padStart(2, '0')}:00:00.000Z` },
      })
      taskCount++
    }
  }
  return { deals: contacts.length, tasks: taskCount }
}
