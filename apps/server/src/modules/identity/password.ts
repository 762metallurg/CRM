import { argon2, randomBytes, timingSafeEqual } from 'node:crypto'
import { verifyPassword as verifyScrypt } from 'better-auth/crypto'

// OWASP's minimum for Argon2id: 19 MiB (memory is in KiB), 2 passes, 1 lane.
const cost = { memory: 19_456, passes: 2, parallelism: 1 }

type Cost = typeof cost

const phc = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/

function derive(password: string, nonce: Buffer, tagLength: number, { memory, passes, parallelism }: Cost) {
  // The same characters can be typed as different code points, depending on the keyboard.
  const message = password.normalize('NFKC')
  return new Promise<Buffer>((resolve, reject) => {
    argon2('argon2id', { message, nonce, tagLength, memory, passes, parallelism }, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })
}

const base64 = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '')

/** Returns the standard PHC string, which carries the salt and cost, so the cost can be raised later. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await derive(password, salt, 32, cost)
  return `$argon2id$v=19$m=${cost.memory},t=${cost.passes},p=${cost.parallelism}$${base64(salt)}$${base64(key)}`
}

/** Accounts created before Argon2id hold better-auth's scrypt hash, `salt:key` in hex. */
export const isLegacyHash = (hash: string) => !hash.startsWith('$argon2id$')

export async function verifyPassword(hash: string, password: string) {
  if (isLegacyHash(hash)) return verifyScrypt({ hash, password })

  const [, memory, passes, parallelism, salt, key] = phc.exec(hash) ?? []
  if (!salt || !key) return false
  const expected = Buffer.from(key, 'base64')
  const actual = await derive(password, Buffer.from(salt, 'base64'), expected.length, {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
  })
  return timingSafeEqual(actual, expected)
}
