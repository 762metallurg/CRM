// The public demo: one click makes a visitor a private copy of sample data, deleted a day later.
import { randomBytes, randomUUID } from 'node:crypto'
import { type Locale, locales } from '@nytka/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { seedWorkspace } from './modules/contacts/index.ts'
import type { Google } from './modules/google/index.ts'
import {
  type Auth,
  countDemoWorkspaces,
  createDemoWorkspace,
  deleteDemoUser,
  demoEmailDomain,
  ensureMembership,
} from './modules/identity/index.ts'
import type { Messaging } from './modules/messaging/index.ts'
import type { Config } from './platform/config.ts'
import type { Db } from './platform/db.ts'
import { sameOrigin } from './platform/security.ts'
import { createCallerFactory } from './platform/trpc.ts'
import { appRouter } from './router.ts'
import { seedSales } from './seed-sales.ts'

const lifetime = 24 * 60 * 60 * 1000
/** Copies one address may make in an hour. */
const perHour = 5
/** Copies alive at once, so that the free database cannot be filled. */
const maxAlive = 200
const contactCount = 60

const visitor = {
  uk: { name: 'Гість демо', rule: 'Угода без руху', task: 'Повернутися до клієнта' },
  en: { name: 'Demo visitor', rule: 'Deal gone quiet', task: 'Get back to the client' },
}

/** Messages from people the copy does not know yet, for the inbox. */
const chats = {
  uk: [
    ['Марина Гнатюк', 'maryna_hn', 'Добрий день! Скільки коштує лендинг і за скільки зробите?'],
    ['Петро Савчук', 'petro_savchuk', 'Вітаю, мені порадили вас. Потрібен бот для запису клієнтів.'],
    ['Леся Кравчук', 'lesia_k', 'Надішліть, будь ласка, приклади ваших робіт.'],
  ],
  en: [
    ['Nora Fletcher', 'nora_fletcher', 'Hi! How much is a landing page, and how soon could you do it?'],
    ['Oscar Reed', 'oscar_reed', 'Hello, a friend recommended you. We need a booking bot.'],
    ['Julia Mercer', 'julia_mercer', 'Could you send a few examples of your work?'],
  ],
} as const

/** Mail from contacts, as a subject and a text. */
const mail = {
  uk: [
    ['Договір на підпис', 'Добрий день! Переглянули договір, є два уточнення щодо строків. Коли зручно обговорити?'],
    ['Рахунок за січень', 'Вітаю! Надішліть, будь ласка, рахунок до пʼятниці, щоб встигнути з оплатою.'],
  ],
  en: [
    ['The contract', 'Hello! We have read the contract and have two questions about the dates. When can we talk?'],
    ['January invoice', 'Hi! Could you send the invoice by Friday, so that we can pay it in time?'],
  ],
} as const

const body = z.object({ locale: z.enum(locales).catch('uk') })

/** Counts attempts per address in memory: one process serves everything, and a restart forgiving is fine. */
function limiter(max: number, windowMs: number) {
  const seen = new Map<string, number[]>()
  return (key: string, now = Date.now()) => {
    for (const [other, times] of seen) if ((times.at(-1) ?? 0) <= now - windowMs) seen.delete(other)
    const recent = (seen.get(key) ?? []).filter((at) => at > now - windowMs)
    if (recent.length >= max) return false
    seen.set(key, [...recent, now])
    return true
  }
}

interface Deps {
  db: Db
  config: Config
  auth: Auth
  messaging: Messaging
  google: Google
  /** The request's headers with the visitor's address, as the auth routes get them. */
  headersOf(request: FastifyRequest): Headers
}

/** Sample companies, contacts, deals, tasks, chats, mail and one rule, in the visitor's language where it matters. */
async function fill(deps: Deps, user: { id: string; name: string; email: string }, locale: Locale) {
  const { db, messaging, google } = deps
  const membership = await ensureMembership(db, user)
  const { workspaceId } = membership
  const context = { db, messaging, google, user, membership }
  const api = createCallerFactory(appRouter)(context)
  await seedWorkspace({ db, workspaceId, userId: user.id, role: 'owner' }, { count: contactCount })
  const sales = await seedSales(context, { locale, withPast: true })
  await api.integrations.enableSimulator()
  // From contacts without a deal: new mail would mark a deal gone quiet as active again.
  const everyone = (await api.contacts.list({ sort: 'recent', limit: contactCount })).items
  const others = everyone.filter((contact) => !sales.contactIds.includes(contact.id))
  for (const [i, [subject, text]] of mail[locale].entries()) {
    await api.email.simulate({ contactId: (others[i] as (typeof others)[number]).id, subject, text })
  }
  for (const [name, username, text] of chats[locale]) {
    await api.conversations.simulate({ sender: { name, username }, text })
  }
  const text = visitor[locale]
  await api.automation.create({
    name: text.rule,
    definition: {
      trigger: 'deal_idle',
      days: 14,
      conditions: {},
      actions: [{ type: 'create_task', title: text.task, assignee: 'owner', dueInDays: 0 }],
    },
  })
}

export function demoRoutes(app: FastifyInstance, deps: Deps) {
  const { db, config, auth } = deps
  const allowed = limiter(perHour, 60 * 60 * 1000)

  app.post('/api/demo', { onRequest: sameOrigin(config), bodyLimit: 1024 }, async (request, reply) => {
    const { locale } = body.parse(request.body ?? {})
    const headers = deps.headersOf(request)
    const address = headers.get('x-client-ip') ?? request.ip
    if (!allowed(address)) return reply.status(429).send({ error: 'TOO_MANY' })
    if ((await countDemoWorkspaces(db)) >= maxAlive) return reply.status(503).send({ error: 'DEMO_FULL' })

    const { name } = visitor[locale]
    const email = `demo-${randomUUID()}${demoEmailDomain}`
    // Nobody is told the password: the session is the only way in.
    const signedUp = await auth.api.signUpEmail({
      body: { name, email, password: randomBytes(32).toString('base64url') },
      headers,
      returnHeaders: true,
    })
    const user = { id: signedUp.response.user.id, name, email }
    try {
      await createDemoWorkspace(db, user.id, name, new Date(Date.now() + lifetime))
      await fill(deps, user, locale)
    } catch (error) {
      await deleteDemoUser(db, user.id)
      throw error
    }
    reply.header('set-cookie', signedUp.headers.getSetCookie())
    return { ok: true }
  })
}
