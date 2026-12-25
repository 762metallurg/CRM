import { describe, expect, it } from 'vitest'
import { seedRefusal } from './seed-guard.ts'

const refusal = (databaseUrl: string, production = false) => seedRefusal({ databaseUrl, production }, {})

describe('seedRefusal', () => {
  it('allows a local development database', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) expect(refusal(`postgres://u:p@${host}:5432/db`)).toBeNull()
  })

  it('refuses production, another host and a string it cannot read', () => {
    expect(refusal('postgres://u:p@localhost/db', true)).toMatch('production')
    expect(refusal('postgres://u:p@ep-x.eu-central-1.aws.neon.tech/db')).toMatch('neon.tech')
    // The query parameter wins over the host in the address.
    expect(refusal('postgres://u:p@localhost/db?host=db.example.com')).toMatch('db.example.com')
    expect(refusal('host=db.example.com dbname=x')).not.toBeNull()
  })
})
