// Fails when the JavaScript needed for the first screen grows past the budget in docs/PLAN.md.
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const budgetKb = 200
const dist = 'apps/web/dist'

type Chunk = { file: string; imports?: string[]; isEntry?: boolean; src?: string }
const manifest: Record<string, Chunk> = JSON.parse(readFileSync(`${dist}/.vite/manifest.json`, 'utf8'))

// The entry plus everything the signed-in home page loads.
const roots = Object.keys(manifest).filter((key) => manifest[key]?.isEntry || /routes\/_app(\/index)?\.tsx/.test(key))
const seen = new Set<string>()
const visit = (key: string) => {
  const chunk = manifest[key]
  if (!chunk || seen.has(chunk.file)) return
  seen.add(chunk.file)
  for (const next of chunk.imports ?? []) visit(next)
}
roots.forEach(visit)

const files = [...seen].filter((f) => f.endsWith('.js'))
const kb = files.reduce((sum, f) => sum + gzipSync(readFileSync(`${dist}/${f}`)).length, 0) / 1024
console.log(`First-screen JavaScript: ${kb.toFixed(1)} KB gzipped (budget ${budgetKb} KB, ${files.length} chunks)`)
if (kb > budgetKb) process.exit(1)
