// Stands in for the model: an OpenAI-compatible server that says what a test tells it to and keeps what it was sent.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export type Turn =
  | { text: string }
  | { tool: string; args: object }
  /** Refused, with a message that quotes the request, as providers do. */
  | { fail: number }
  /** Some of an answer, and then nothing more. */
  | { hang: string }

export interface Sent {
  model: string
  tool_choice?: string
  tools?: { function: { name: string } }[]
  messages: { role: string; content: unknown; tool_calls?: unknown[] }[]
}

export function createFakeLlm() {
  const script: Turn[] = []
  const requests: Sent[] = []
  let calls = 0
  /** What is said when the script has run out. */
  let fallback: Turn | ((sent: Sent) => Turn) = { text: 'Гаразд.' }

  const server = createServer((request, response) => {
    // For whoever waits for it to be up.
    if (request.method === 'GET') return response.end('ok')
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const sent = JSON.parse(body) as Sent
      requests.push(sent)
      const turn = script.shift() ?? (typeof fallback === 'function' ? fallback(sent) : fallback)
      if ('fail' in turn) {
        response.writeHead(turn.fail, { 'content-type': 'application/json' })
        return response.end(JSON.stringify({ error: { message: `refused: ${body}` } }))
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (delta: object, finish: string | null = null, usage?: object) =>
        response.write(
          `data: ${JSON.stringify({
            id: 'fake',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'fake',
            choices: [{ index: 0, delta, finish_reason: finish }],
            usage,
          })}\n\n`,
        )
      const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 }
      if ('hang' in turn) return send({ role: 'assistant', content: turn.hang })
      if ('text' in turn) {
        send({ role: 'assistant', content: turn.text })
        send({}, 'stop', usage)
      } else {
        const fn = { name: turn.tool, arguments: JSON.stringify(turn.args) }
        send({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${++calls}`, type: 'function', function: fn }] })
        send({}, 'tool_calls', usage)
      }
      response.end('data: [DONE]\n\n')
    })
  })

  return {
    requests,
    say(...turns: Turn[]) {
      script.push(...turns)
    },
    otherwise(turn: Turn | ((sent: Sent) => Turn)) {
      fallback = turn
    },
    reset() {
      script.length = 0
      requests.length = 0
      fallback = { text: 'Гаразд.' }
    },
    async start(port = 0) {
      await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
    },
    async stop() {
      server.closeAllConnections()
      await new Promise((done) => server.close(done))
    },
  }
}
