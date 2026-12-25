// Fails on calls that let stored text become markup or SQL. See docs/ARCHITECTURE.md, "Security".
import { globSync, readFileSync } from 'node:fs'

const banned = [
  /dangerouslySetInnerHTML/,
  /\b(inner|outer)HTML\b/,
  /\binsertAdjacentHTML\b/,
  /\bdocument\.write\b/,
  /\beval\(/,
  /\bnew Function\b/,
  /\bsql\.raw\b/,
  // The driver takes a plain string, which invites building a query by hand. Tests use it with parameters.
  /\$client\.query\b/,
]

const files = globSync(['apps/*/src/**/*.{ts,tsx,js}', 'apps/web/public/**/*.js', 'packages/*/src/**/*.ts']).filter(
  (file) => !/\.test\.tsx?$|[\\/]test[\\/]/.test(file),
)

const found = files.flatMap((file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line, index) =>
      banned.filter((call) => call.test(line)).map((call) => `${file}:${index + 1} matches ${call.source}`),
    ),
)

if (files.length === 0) found.push('No source files found: check the patterns.')
if (found.length > 0) {
  console.error(found.join('\n'))
  process.exit(1)
}
console.log(`No banned calls in ${files.length} files.`)
