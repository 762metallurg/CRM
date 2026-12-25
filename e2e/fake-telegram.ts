// Stands in for the Telegram Bot API, so that the browser tests can connect a bot without the real one.
// `node fake-telegram.ts <port>`. A token that starts with 401 is refused.
import { createServer } from 'node:http'

createServer((request, response) => {
  const [, id, method] = /^\/bot(\d+):[^/]+\/(\w+)$/.exec(request.url ?? '') ?? []
  const answer = (status: number, body: object) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(body))
  }
  if (!id) return answer(request.url === '/health' ? 200 : 404, { ok: request.url === '/health' })
  if (id.startsWith('401')) return answer(401, { ok: false })
  if (method === 'getMe') return answer(200, { ok: true, result: { id: Number(id), username: `test_${id}_bot` } })
  // Long polling: nothing ever arrives, so hold the request as Telegram would.
  if (method === 'getUpdates') {
    const timer = setTimeout(() => answer(200, { ok: true, result: [] }), 25_000)
    response.on('close', () => clearTimeout(timer))
    return
  }
  answer(200, { ok: true, result: true })
}).listen(Number(process.argv[2]), '127.0.0.1')
