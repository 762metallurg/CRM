// Measures API response times on a large workspace: pnpm --filter @nytka/server bench
// Drops and refills a database of its own, nytka_bench, next to the development one.
import { sql } from 'drizzle-orm'
import { buildApp } from './app.ts'
import { seedWorkspace } from './modules/contacts/index.ts'
import { createGoogle } from './modules/google/index.ts'
import { ensureMembership } from './modules/identity/index.ts'
import { createMessaging } from './modules/messaging/index.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'
import { createCallerFactory } from './platform/trpc.ts'
import { appRouter } from './router.ts'
import { testDatabaseUrl } from './test/database.ts'
import { recreateDatabase } from './test/global-setup.ts'

const contacts = 10_000
const activities = 100_000
const deals = 2_000
const runs = 100

const url = testDatabaseUrl('nytka_bench')
await recreateDatabase(url)
const config = loadConfig({ DATABASE_URL: url, APP_URL: 'http://localhost:3999' })
const db = createDb(url)
const app = await buildApp(db, config)
await app.listen({ port: 0, host: '127.0.0.1' })
const address = app.server.address()
if (!address || typeof address === 'string') throw new Error('no port')
const base = `http://127.0.0.1:${address.port}`

const signUp = await fetch(`${base}/api/auth/sign-up/email`, {
  method: 'POST',
  headers: { origin: config.appUrl, 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'Bench', email: 'bench@example.com', password: 'bench-password' }),
})
if (!signUp.ok) throw new Error(`sign-up ${signUp.status}`)
const cookie = signUp.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ')
const { user } = (await signUp.json()) as { user: { id: string; name: string; email: string } }

console.log('Filling the workspace…')
const membership = await ensureMembership(db, user)
const { workspaceId } = membership
await seedWorkspace({ db, workspaceId, userId: user.id, role: 'owner' }, { count: contacts })
const messaging = createMessaging(config)
const google = createGoogle(db, config, messaging)
const api = createCallerFactory(appRouter)({ db, messaging, google, user, membership })
await api.pipelines.ensure({
  name: 'Bench',
  stages: ['New', 'Qualified', 'Proposal', 'Negotiation'].map((name, i) => ({ name, probability: 10 + i * 20 })),
})
const [pipeline] = await api.pipelines.list()
if (!pipeline) throw new Error('no pipeline')
const people = (await api.contacts.list({ sort: 'recent', limit: 100 })).items
for (let i = 0; i < deals; i++) {
  const person = people[i % people.length] as (typeof people)[number]
  const stage = pipeline.stages[i % pipeline.stages.length] as (typeof pipeline.stages)[number]
  const { id } = await api.deals.create({
    title: `Deal ${i}`,
    stageId: stage.id,
    amount: 100_000 + i,
    contactIds: [person.id],
  })
  if (i % 5 === 0) await api.deals.setStatus({ id, status: i % 10 === 0 ? 'won' : 'lost' })
  if (i % 4 === 0) {
    await api.tasks.create({
      title: `Task ${i}`,
      dealId: id,
      due: { on: new Date(Date.now() + ((i % 20) - 10) * 86_400_000).toISOString().slice(0, 10), at: null },
    })
  }
}
// The rest of the timeline is notes, spread over the contacts.
await db.execute(sql`with missing as (
    select generate_series(1, ${activities}::int - (select count(*)::int from activity
      where workspace_id = ${workspaceId})) as n
  ), people as (
    select id, company_id, row_number() over (order by id) as n from contact where workspace_id = ${workspaceId}
  ), made as (
    insert into note (workspace_id, body, author_id, created_at)
    select ${workspaceId}, 'Bench note ' || n, ${user.id}, now() - (n % 180) * interval '1 day' from missing
    returning id, body, created_at
  )
  insert into activity (workspace_id, type, actor_id, contact_id, company_id, note_id, created_at)
  select ${workspaceId}, 'note', ${user.id}, people.id, people.company_id, made.id, made.created_at
  from made join people on people.n = 1 + (split_part(made.body, ' ', 3)::int % ${contacts}::int)`)
await db.execute(sql`analyze`)

const person = people[0] as (typeof people)[number]
const company = (await api.companies.list({})).items[0]
const deal = (await api.deals.list({})).items[0]
if (!company || !deal) throw new Error('nothing to open')
const month = new Date().toISOString().slice(0, 7)
const cases: [string, string, object?][] = [
  ['contacts, newest', 'contacts.list', { sort: 'recent' }],
  ['contacts, by name', 'contacts.list', { sort: 'name' }],
  ['contacts, count', 'contacts.count', {}],
  ['one contact', 'contacts.get', { id: person.id }],
  ['contact timeline', 'timeline.list', { record: { contactId: person.id } }],
  ['company timeline', 'timeline.list', { record: { companyId: company.id } }],
  ['companies', 'companies.list', {}],
  ['search, a name', 'search.global', { q: 'коваленко' }],
  ['search, matches everyone', 'search.global', { q: 'example' }],
  ['deal board', 'deals.board', { pipelineId: pipeline.id }],
  ['deal table', 'deals.list', {}],
  ['one deal', 'deals.get', { id: deal.id }],
  ['open tasks', 'tasks.list', {}],
  ['reports', 'reports.get', { pipelineId: pipeline.id, month }],
]

const results: { request: string; p50: number; p95: number }[] = []
for (const [request, path, input] of cases) {
  const address = `${base}/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input ?? {}))}`
  const times: number[] = []
  // The first few only warm caches up and are not counted.
  for (let i = -3; i < runs; i++) {
    const from = performance.now()
    const response = await fetch(address, { headers: { cookie } })
    await response.arrayBuffer()
    if (!response.ok) throw new Error(`${path} ${response.status}`)
    if (i >= 0) times.push(performance.now() - from)
  }
  times.sort((a, b) => a - b)
  const at = (share: number) => Math.round(times[Math.ceil(share * runs) - 1] as number)
  results.push({ request, p50: at(0.5), p95: at(0.95) })
}
const counts = await db.execute(sql`select (select count(*) from contact) as contacts,
  (select count(*) from activity) as activities, (select count(*) from deal) as deals`)
console.log((counts as unknown as { rows: object[] }).rows[0])
console.table(results)
await app.close()
await db.$client.end()
