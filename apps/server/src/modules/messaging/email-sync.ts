// Copies the mail that is to or from a contact, and no other: Gmail is only ever asked for those addresses.
// `history.list` is not used, as it would list everybody's mail.
import { createHash } from 'node:crypto'
import { mailHistoryDays } from '@nytka/shared'
import { and, eq, inArray, notInArray } from 'drizzle-orm'
import type { EmailAdapter } from '../../integrations/email.ts'
import type { SyncAccount } from '../../integrations/sync.ts'
import type { Db } from '../../platform/db.ts'
import type { Events } from '../../platform/events.ts'
import { listEmailAddresses } from '../contacts/index.ts'
import {
  AccountGone,
  type AddressBook,
  assertStillConnected,
  counterpart,
  isOutgoing,
  storeEmail,
} from './email-store.ts'
import { conversation, mailSyncedAddress, message } from './schema.ts'

/** Addresses in one search. */
const addressesPerSearch = 20
/**
 * Messages fetched in one run. A fetch costs 60 of the 6000 quota units Gmail allows a minute, so a large first
 * copy goes on over several runs.
 */
export const fetchesPerRun = 80
/** Asked for again each run, since a message can turn up in a search a little after it was received. */
const overlap = 60 * 60_000
/** Fetched and found not to be kept, so that they are not fetched on every run. */
const maxSkipped = 1000

const day = 86_400_000

interface Cursor {
  /** Mail of the addresses already copied is complete up to here, in milliseconds. */
  since: number
  skipped: string[]
  /** A digest of the addresses `skipped` was judged against. */
  book: string
}

function readCursor(value: string | null): Cursor | null {
  try {
    const { since, skipped, book } = JSON.parse(value ?? 'null') as Partial<Cursor>
    if (typeof since !== 'number') return null
    return { since, skipped: Array.isArray(skipped) ? skipped : [], book: typeof book === 'string' ? book : '' }
  } catch {
    return null
  }
}

async function addressBook(db: Db, account: SyncAccount) {
  const book: AddressBook = new Map()
  for (const { address, ...contact } of await listEmailAddresses(db, account.workspaceId)) {
    // Saved on a contact, the account's own address would match the whole mailbox.
    if (address === account.email) continue
    const earlier = book.get(address)
    if (!earlier) book.set(address, contact)
    else if (contact.vouched) earlier.vouched = true
  }
  return book
}

const chunks = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

/**
 * Gets the cursor it returned last time (null at first) and returns the next one, which is saved only when it
 * returns. Safe to run again from the same cursor. Each address gets its own first copy, of the last 30 days.
 */
export async function syncMail(
  deps: { db: Db; events: Events; adapter: EmailAdapter },
  account: SyncAccount,
  cursor: string | null,
): Promise<string | null> {
  const { db, events, adapter } = deps
  const started = Date.now()
  const last = readCursor(cursor)
  const book = await addressBook(db, account)
  const addresses = [...book.keys()]

  // An address that was removed is forgotten, and copied afresh if it comes back.
  await db
    .delete(mailSyncedAddress)
    .where(
      and(
        eq(mailSyncedAddress.workspaceId, account.workspaceId),
        eq(mailSyncedAddress.accountId, account.id),
        addresses.length ? notInArray(mailSyncedAddress.address, addresses) : undefined,
      ),
    )
  const rows = await db
    .select({ address: mailSyncedAddress.address })
    .from(mailSyncedAddress)
    .where(and(eq(mailSyncedAddress.workspaceId, account.workspaceId), eq(mailSyncedAddress.accountId, account.id)))
  const synced = new Set(rows.map((row) => row.address))

  // What was not worth keeping for one set of addresses may be for another, such as a newly saved one.
  const digest = createHash('sha256').update(addresses.toSorted().join('\n')).digest('base64url')
  const skipped = new Set(last?.book === digest ? last.skipped : [])
  const changed = new Set<string>()
  let fetches = fetchesPerRun

  /**
   * Copies oldest first: a thread then takes its subject and name from its first letter, and each later one counts
   * as it comes. False when the run's share of fetches ran out before the end.
   */
  async function copy(group: string[], after: Date, live: boolean) {
    // The search lists the newest first, so every page is read before anything is fetched.
    const found: string[] = []
    let pageToken: string | undefined
    do {
      const page = await adapter.find(await account.accessToken(), { addresses: group, after, pageToken })
      pageToken = page.nextPageToken ?? undefined
      found.push(...page.ids)
    } while (pageToken)
    if (found.length === 0) return true
    const saved = await db
      .select({ externalId: message.externalId })
      .from(message)
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .where(
        and(
          eq(message.workspaceId, account.workspaceId),
          eq(conversation.accountId, account.id),
          inArray(message.externalId, found),
        ),
      )
    const have = new Set(saved.map((row) => row.externalId))
    for (const id of found.reverse()) {
      if (have.has(id) || skipped.has(id)) continue
      if (fetches === 0) return false
      fetches--
      const email = await adapter.get(await account.accessToken(), id)
      // Gmail's search is looser than an exact match, so what it returns is checked again.
      if (!email || !counterpart(email, book, isOutgoing(account, email))) {
        skipped.add(id)
        continue
      }
      const conversationId = await storeEmail(db, account, email, book, live)
      if (conversationId) changed.add(conversationId)
    }
    return true
  }

  try {
    let since = started
    const known = addresses.filter((address) => synced.has(address))
    const after = new Date(last ? last.since - overlap : started - mailHistoryDays * day)
    for (const group of chunks(known, addressesPerSearch)) {
      if (!(await copy(group, after, true))) {
        since = after.getTime() + overlap
        break
      }
    }
    const fresh = addresses.filter((address) => !synced.has(address))
    for (const group of chunks(fresh, addressesPerSearch)) {
      if (!(await copy(group, new Date(started - mailHistoryDays * day), false))) break
      await db.transaction(async (tx) => {
        await assertStillConnected(tx, account.id)
        await tx
          .insert(mailSyncedAddress)
          .values(group.map((address) => ({ workspaceId: account.workspaceId, accountId: account.id, address })))
          .onConflictDoNothing()
      })
    }
    return JSON.stringify({ since, skipped: [...skipped].slice(-maxSkipped), book: digest } satisfies Cursor)
  } catch (error) {
    if (error instanceof AccountGone) return cursor
    throw error
  } finally {
    for (const id of changed) events.publish(account.workspaceId, { type: 'conversation', id })
  }
}
