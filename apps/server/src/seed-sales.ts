// Sample deals and tasks on top of the sample contacts. Goes through the API, so history and timelines match.

import type { Locale } from '@nytka/shared'
import { backdateContact } from './modules/contacts/index.ts'
import { backdateDeal } from './modules/deals/index.ts'
import { backdateDealActivity } from './modules/timeline/index.ts'
import type { Context } from './platform/trpc.ts'
import { createCallerFactory } from './platform/trpc.ts'
import { appRouter } from './router.ts'

const words = {
  uk: {
    pipeline: 'Основна воронка',
    stages: ['Нові', 'Кваліфіковані', 'Пропозиція', 'Перемовини'],
    deals: ['Лендинг', 'Інтернет-магазин', 'Редизайн сайту', 'Бот для запису', 'SEO на 3 місяці', 'CRM для відділу'],
    tasks: ['Передзвонити', 'Надіслати пропозицію', 'Узгодити договір', 'Підготувати кошторис', 'Написати в Telegram'],
    lost: 'Обрали інших',
  },
  en: {
    pipeline: 'Sales pipeline',
    stages: ['New', 'Qualified', 'Proposal', 'Negotiation'],
    deals: ['Landing page', 'Online store', 'Website redesign', 'Booking bot', 'SEO, 3 months', 'Team CRM'],
    tasks: ['Call back', 'Send the proposal', 'Agree the contract', 'Prepare an estimate', 'Write in Telegram'],
    lost: 'Chose someone else',
  },
}
const probabilities = [10, 30, 50, 70]

const day = 86_400_000
/** How long ago the closed sample deals ended. Some today, so that this month has figures even on its first day. */
const closedAgo = [0, 0, 0, 5, 12, 19, 26, 33, 40, 47, 54]

interface SalesOptions {
  locale?: Locale
  /** Dates the deals over the last months, so that reports and "gone quiet" have something to show. */
  withPast?: boolean
}

export async function seedSales(context: Context, { locale = 'uk', withPast = false }: SalesOptions = {}) {
  const api = createCallerFactory(appRouter)(context)
  const text = words[locale]
  const stages = text.stages.map((name, i) => ({ name, probability: probabilities[i] as number }))
  await api.pipelines.ensure({ name: text.pipeline, stages })
  const [pipeline] = await api.pipelines.list()
  if (!pipeline) throw new Error('pipeline missing')
  const contacts = (await api.contacts.list({ sort: 'recent', limit: 36 })).items
  const date = (offset: number) => new Date(Date.now() + offset * day).toISOString().slice(0, 10)
  const ago = (days: number) => new Date(Date.now() - days * day)

  let taskCount = 0
  let closedCount = 0
  for (const [i, contact] of contacts.entries()) {
    const stage = pipeline.stages[i % pipeline.stages.length] as (typeof pipeline.stages)[number]
    const first = pipeline.stages[0] as typeof stage
    const { id } = await api.deals.create({
      title: text.deals[i % text.deals.length] as string,
      stageId: first.id,
      amount: (12 + ((i * 17) % 130)) * 1000_00,
      contactIds: [contact.id],
      expectedCloseOn: date((i % 40) - 5),
    })
    if (stage.id !== first.id) await api.deals.move({ id, stageId: stage.id })
    const won = i % 9 === 4 || i % 9 === 1
    const lost = !won && i % 11 === 7
    if (won) await api.deals.setStatus({ id, status: 'won' })
    else if (lost) await api.deals.setStatus({ id, status: 'lost', lostReason: text.lost })
    // Every fourth deal is left without a next step, so that the warning has something to show.
    else if (i % 4 !== 3) {
      const on = date((i % 9) - 2)
      await api.tasks.create({
        title: text.tasks[i % text.tasks.length] as string,
        dealId: id,
        contactId: contact.id,
        due: { on, at: i % 3 === 0 ? null : `${on}T${String(7 + (i % 9)).padStart(2, '0')}:00:00.000Z` },
      })
      taskCount++
    }
    if (!withPast) continue

    // Closed ones ended over the last two months; open ones are up to six weeks old, some gone quiet.
    const closed = won || lost
    const closedDays = closed ? (closedAgo[closedCount++ % closedAgo.length] as number) : 0
    const createdDays = closed ? closedDays + 10 + ((i * 5) % 30) : 3 + ((i * 11) % 40)
    const quietDays = i % 5 === 2 ? Math.min(createdDays, 9 + (i % 12)) : 0
    const createdAt = ago(createdDays)
    const lastActivityAt = ago(closed ? closedDays : quietDays)
    const { db } = context
    const workspaceId = context.membership?.workspaceId as string
    await backdateDeal(db, workspaceId, id, { createdAt, closedAt: closed ? ago(closedDays) : null, lastActivityAt })
    await backdateDealActivity(db, workspaceId, id, createdAt)
    // Making the deal marked its contact as active just now, which would hide that the deal is quiet.
    await backdateContact(db, workspaceId, contact.id, lastActivityAt)
  }
  return { deals: contacts.length, tasks: taskCount, contactIds: contacts.map((c) => c.id) }
}
