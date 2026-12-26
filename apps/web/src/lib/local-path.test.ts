import { expect, it } from 'vitest'
import { localPath } from './local-path.ts'

it('keeps a path on this site', () => {
  for (const path of ['/', '/invite/a-b_C1', '/tasks?view=week#top']) expect(localPath(path)).toBe(path)
})

it('drops anything that could leave the site', () => {
  const elsewhere = ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'invite', '', 5]
  for (const value of elsewhere) expect(localPath(value)).toBeUndefined()
})
