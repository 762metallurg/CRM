// Fills a user's workspace with sample data: pnpm --filter @nytka/server seed <user-email> [count]
import { normalizeEmail } from '@nytka/shared'
import { eq } from 'drizzle-orm'
import { seedWorkspace } from './modules/contacts/index.ts'
import { ensureMembership, user } from './modules/identity/index.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'

const [email, countText = '200'] = process.argv.slice(2)
const count = Number(countText)
if (!email || !Number.isInteger(count) || count < 1 || count > 100_000) {
  console.error('Usage: pnpm --filter @nytka/server seed <user-email> [count, 1 to 100000]')
  process.exit(1)
}

const db = createDb(loadConfig().databaseUrl)
const [account] = await db
  .select({ id: user.id, name: user.name })
  .from(user)
  .where(eq(user.email, normalizeEmail(email)))
if (!account) {
  console.error(`No user with the email ${email}. Sign up in the app first.`)
  await db.$client.end()
  process.exit(1)
}
const { workspaceId } = await ensureMembership(db, account)
const created = await seedWorkspace({ db, workspaceId, userId: account.id }, { count })
console.log(`Added ${created.contacts} contacts, ${created.companies} companies and ${created.notes} notes.`)
await db.$client.end()
