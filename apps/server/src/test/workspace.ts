import { randomUUID } from 'node:crypto'
import { createGoogle } from '../modules/google/index.ts'
import { ensureMembership, user } from '../modules/identity/index.ts'
import { createMessaging, type Messaging } from '../modules/messaging/index.ts'
import { type Config, loadConfig } from '../platform/config.ts'
import type { Db } from '../platform/db.ts'
import { createCallerFactory } from '../platform/trpc.ts'
import { appRouter } from '../router.ts'

/** A fresh user in a fresh workspace, with the API called directly (no HTTP). */
export async function testWorkspace(
  db: Db,
  name = 'Олексій',
  messaging: Messaging = createMessaging(loadConfig({})),
  config: Config = loadConfig({}),
) {
  const email = `${randomUUID()}@example.com`
  const [created] = await db.insert(user).values({ name, email }).returning({ id: user.id })
  if (!created) throw new Error('user insert returned no row')
  const account = { id: created.id, name, email }
  const membership = await ensureMembership(db, account)
  const api = createCallerFactory(appRouter)({
    db,
    messaging,
    google: createGoogle(db, config, messaging),
    user: account,
    membership,
  })
  return { api, messaging, userId: account.id, workspaceId: membership.workspaceId }
}
