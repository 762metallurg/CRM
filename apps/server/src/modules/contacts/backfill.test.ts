import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import { afterAll, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { companySearchText } from './companies.ts'
import { company } from './schema.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

const migrations = fileURLToPath(new URL('../../../drizzle', import.meta.url))
const folder = readdirSync(migrations).find((name) => name.endsWith('backfill_company_phone_search'))
const backfill = readFileSync(`${migrations}/${folder}/migration.sql`, 'utf8')

it('rebuilds old company search keys exactly as new ones are built, however often it runs', async () => {
  const { workspaceId } = await testWorkspace(db)
  const companies = [
    { name: 'ТОВ «Явір»', domain: 'Yavir.ua', phone: '067 123-45-67' },
    { name: 'ПАМ’ЯТЬ  і  Ко', domain: null, phone: '+38 (050) 111 22 33' },
    { name: 'Без домену', domain: '', phone: '380671112233' },
    { name: 'Внутрішній', domain: null, phone: '12-34' },
    { name: 'Не номер', domain: null, phone: 'немає' },
  ]
  // As saved before normalisation: the phone as typed, without brackets and dashes.
  await db
    .insert(company)
    .values(companies.map((c) => ({ ...c, workspaceId, searchText: `${c.name} ${c.phone}`.toLowerCase() })))

  const run = () => db.$client.query(backfill)
  await run()
  const rows = await db.select().from(company).where(eq(company.workspaceId, workspaceId))
  expect(rows.map((r) => r.searchText)).toEqual(rows.map((r) => companySearchText(r)))
  expect((await run()).rowCount).toBe(0)
})
