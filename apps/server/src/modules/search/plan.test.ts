import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { recreateDatabase } from '../../test/global-setup.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { seedWorkspace } from '../contacts/index.ts'
import { companyMatches, contactMatches, dealMatches, noteMatches } from './queries.ts'
import { tuneForSearch } from './service.ts'
import { searchWords } from './terms.ts'

// A database of its own: the test depends on what the planner's statistics say.
const url = testDatabaseUrl(`nytka_plan${process.env.TEST_DB_SUFFIX ?? ''}`)
const db = createDb(url)
let ctx: { db: typeof db; workspaceId: string; userId: string; role: 'owner' }

/** A note on every contact, written directly like the deals. */
async function fillNotes(workspaceId: string) {
  await db.$client.query(
    `with made as (
       insert into note (id, workspace_id, body) select id, workspace_id, search_text from contact where workspace_id = $1
       returning id
     )
     insert into activity (id, workspace_id, type, contact_id, note_id)
     select gen_random_uuid(), $1, 'note', made.id, made.id from made`,
    [workspaceId],
  )
}

/** As many deals as contacts, titled after them, written directly: the API would take minutes. */
async function fillDeals(workspaceId: string, count: number) {
  await db.$client.query(
    `with p as (insert into pipeline (id, workspace_id, name) values (gen_random_uuid(), $1, 'p') returning id),
     s as (insert into stage (id, workspace_id, pipeline_id, name, position, probability)
       select gen_random_uuid(), $1, id, 's', 0, 10 from p returning id, pipeline_id)
     insert into deal (id, workspace_id, pipeline_id, stage_id, title, search_text)
     select gen_random_uuid(), $1, s.pipeline_id, s.id, c.name, c.search_text
     from s, (select name, search_text from contact where workspace_id = $1 limit $2) c`,
    [workspaceId, count],
  )
}

beforeAll(async () => {
  await recreateDatabase(url)
  for (const table of ['contact', 'company', 'deal', 'note']) {
    await db.$client.query(`alter table ${table} set (autovacuum_enabled = false)`)
  }
  const fill = async (count: number, seed: number) => {
    const { workspaceId, userId } = await testWorkspace(db)
    await seedWorkspace({ db, workspaceId, userId, role: 'owner' as const }, { count, seed })
    await fillDeals(workspaceId, count)
    await fillNotes(workspaceId)
    return { db, workspaceId, userId, role: 'owner' as const }
  }
  // Statistics taken before one workspace grew large, as after a bulk import and before autovacuum.
  await fill(200, 2)
  await db.$client.query('analyze')
  ctx = await fill(5000, 1)
}, 60_000)
afterAll(() => db.$client.end())

describe('name search on a large workspace with old statistics', () => {
  it('asks the trigram index for a rare word in notes', async () => {
    // Notes are written one at a time, never in bulk, so their statistics keep up.
    await db.$client.query('analyze note, activity')
    await db.transaction(async (tx) => {
      await tuneForSearch(tx)
      const query = noteMatches(tx, ctx, searchWords('щзшгнек'))
      const plan = (await tx.execute(sql`explain ${query.getSQL()}`)) as unknown as { rows: object[] }
      expect(JSON.stringify(plan.rows)).toContain('note_search_idx')
    })
  })

  it.each(['коваленко', 'щзшгнек', 'олена коваленко', '24-7 явір'])('asks the trigram index for "%s"', async (q) => {
    await db.transaction(async (tx) => {
      await tuneForSearch(tx)
      for (const [query, index] of [
        [contactMatches(tx, ctx, searchWords(q)), 'contact_search_idx'],
        [companyMatches(tx, ctx, searchWords(q)), 'company_search_idx'],
        [dealMatches(tx, ctx, searchWords(q)), 'deal_search_idx'],
      ] as const) {
        // The raw result is node-postgres's own, which drizzle's types do not spell out.
        const plan = (await tx.execute(sql`explain ${query.getSQL()}`)) as unknown as { rows: object[] }
        const text = JSON.stringify(plan.rows)
        expect(text).toContain(index)
        // No scan of the whole workspace through one of its b-trees.
        expect(text).not.toMatch(/(contact|company|deal)_(name|recent|company|workspace_id|board|title)_(idx|key)/)
      }
    })
  })
})
