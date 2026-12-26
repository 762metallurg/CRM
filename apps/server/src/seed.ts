// Fills a user's workspace with sample data: pnpm --filter @nytka/server seed <user-email> [count]
// Anything but a local development database also needs --allow-remote.
import { normalizeEmail } from '@nytka/shared'
import { eq } from 'drizzle-orm'
import { seedWorkspace } from './modules/contacts/index.ts'
import { createGoogle } from './modules/google/index.ts'
import { ensureMembership, user } from './modules/identity/index.ts'
import { createMessaging } from './modules/messaging/index.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'
import { seedRefusal } from './platform/seed-guard.ts'
import { seedSales } from './seed-sales.ts'

const allowFlag = '--allow-remote'
const args = process.argv.slice(2)
const [email, countText = '200'] = args.filter((arg) => arg !== allowFlag)
const count = Number(countText)
if (!email || !Number.isInteger(count) || count < 1 || count > 100_000) {
  console.error('Usage: pnpm --filter @nytka/server seed <user-email> [count, 1 to 100000]')
  process.exit(1)
}

const config = loadConfig()
const refusal = seedRefusal(config)
if (refusal && !args.includes(allowFlag)) {
  console.error(
    `Not seeding: ${refusal}. Sample records would be mixed into real ones; pass ${allowFlag} to do it anyway.`,
  )
  process.exit(1)
}

const db = createDb(config.databaseUrl)
const [account] = await db
  .select({ id: user.id, name: user.name })
  .from(user)
  .where(eq(user.email, normalizeEmail(email)))
if (!account) {
  console.error(`No user with the email ${email}. Sign up in the app first.`)
  await db.$client.end()
  process.exit(1)
}
const membership = await ensureMembership(db, account)
const { workspaceId } = membership
const created = await seedWorkspace({ db, workspaceId, userId: account.id, role: 'owner' }, { count })
const messaging = createMessaging(config)
const google = createGoogle(db, config, messaging)
const sales = await seedSales({ db, messaging, google, user: { ...account, email }, membership })
console.log(
  `Added ${created.contacts} contacts, ${created.companies} companies, ${created.notes} notes, ` +
    `${sales.deals} deals and ${sales.tasks} tasks.`,
)
await db.$client.end()
