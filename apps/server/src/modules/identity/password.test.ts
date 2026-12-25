import { argon2Sync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from './password.ts'

describe('password hashing', () => {
  it('accepts the right password only, with a new salt each time', async () => {
    const [first, second] = await Promise.all([hashPassword('correct-horse'), hashPassword('correct-horse')])
    expect(first).not.toBe(second)
    expect(await verifyPassword(first, 'correct-horse')).toBe(true)
    expect(await verifyPassword(first, 'wrong-horse')).toBe(false)
  })

  it('treats composed and decomposed letters as the same password', async () => {
    const hash = await hashPassword('пароль-ї'.normalize('NFC'))
    expect(await verifyPassword(hash, 'пароль-ї'.normalize('NFD'))).toBe(true)
  })

  it('verifies with the cost written in the hash', async () => {
    // Made with m=4096, t=3, p=1, which is not the current cost.
    const nonce = Buffer.alloc(16, 1)
    const key = argon2Sync('argon2id', {
      message: 'correct-horse',
      nonce,
      memory: 4096,
      passes: 3,
      parallelism: 1,
      tagLength: 32,
    })
    const hash = `$argon2id$v=19$m=4096,t=3,p=1$${nonce.toString('base64').replace(/=+$/, '')}$${key.toString('base64').replace(/=+$/, '')}`
    expect(await verifyPassword(hash, 'correct-horse')).toBe(true)
  })

  it('refuses a damaged hash', async () => {
    expect(await verifyPassword('$argon2id$broken', 'correct-horse')).toBe(false)
  })
})
