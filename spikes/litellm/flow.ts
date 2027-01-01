// The two things eval.ts does not cover: a streamed turn, and continuing after the user accepts or rejects.
// Usage: node flow.ts [model]
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { isStepCount, type ModelMessage, streamText, type ToolApprovalResponse } from 'ai'
import { CHANGES, system, tools } from './crm.ts'

const provider = createOpenAICompatible({
  name: 'litellm',
  baseURL: process.env.LLM_BASE_URL ?? 'http://localhost:4000/v1',
  apiKey: process.env.LLM_API_KEY ?? 'sk-spike-local',
})

async function turn(messages: ModelMessage[]) {
  const started = performance.now()
  let firstText: number | undefined
  const result = streamText({
    model: provider(process.argv[2] ?? 'local'),
    instructions: system(),
    messages,
    tools,
    toolApproval: Object.fromEntries(CHANGES.map((name) => [name, 'user-approval' as const])),
    stopWhen: isStepCount(8),
    temperature: 0,
  })
  const seen: string[] = []
  const approvals: string[] = []
  let text = ''
  for await (const part of result.stream) {
    if (part.type === 'text-delta') {
      firstText ??= Math.round((performance.now() - started) / 1000)
      text += part.text
    }
    if (part.type === 'tool-call') seen.push(`call ${part.toolName}`)
    if (part.type === 'tool-result') seen.push(`ran ${part.toolName}`)
    if (part.type === 'tool-approval-request') approvals.push(part.approvalId)
    if (part.type === 'error') throw part.error
  }
  console.log({ seen, waiting: approvals.length, firstTextAfterSeconds: firstText, text })
  return { approvals, messages: [...messages, ...(await result.responseMessages)] }
}

const first = await turn([
  { role: 'user', content: 'Постав задачу на завтра: зателефонувати Галині Коваленко по угоді про сайт.' },
])

for (const approved of [true, false]) {
  console.log(`\n== the user ${approved ? 'accepts' : 'rejects'}`)
  const content: ToolApprovalResponse[] = first.approvals.map((approvalId) => ({
    type: 'tool-approval-response',
    approvalId,
    approved,
    ...(approved ? {} : { reason: 'The user declined. Do not call this again. Say that nothing was changed.' }),
  }))
  await turn([...first.messages, { role: 'tool', content }])
}
