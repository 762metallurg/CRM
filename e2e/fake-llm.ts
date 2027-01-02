// The model for the browser tests: what it does depends on the words of the question, so that tests running at
// once do not share a script.
import { createFakeLlm, type Sent, type Turn } from '../apps/server/src/test/fake-llm.ts'

function reply({ messages }: Sent): Turn {
  const asked = JSON.stringify(messages.findLast((message) => message.role === 'user')?.content)
  if (asked.includes('Зависни')) return { hang: 'Думаю над цим' }
  if (asked.includes('Зламайся')) return { fail: 400 }
  const name = /Знайди (\p{L}+)/u.exec(asked)?.[1]
  if (name && messages.at(-1)?.role !== 'tool') return { tool: 'search', args: { query: name } }
  if (name) return { text: `Знайдено контакт: ${name} Коваль. [посилання](https://example.com)` }
  return { text: 'Гаразд.' }
}

const llm = createFakeLlm()
llm.otherwise(reply)
await llm.start(Number(process.argv[2]))
