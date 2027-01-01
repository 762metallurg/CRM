// The loop: ask the model, run the tools it calls, ask again, and say what happens as it happens.
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { AssistantEvent } from '@nytka/shared'
import { type ModelMessage, streamText, type ToolSet } from 'ai'
import type { LlmConfig } from '../../platform/config.ts'

/** Calls to the model for one question. The last one may not use tools, so that it answers. */
const maxSteps = 8
/** Tokens, asked and answered together, after which the model has to answer. */
const tokenBudget = 40_000
const maxAnswerTokens = 2000

interface Run {
  llm: LlmConfig
  instructions: string
  /** The chat so far, ending with the question. */
  messages: ModelMessage[]
  tools: ToolSet
  signal: AbortSignal
  emit(event: AssistantEvent): void
  /** Each finished step, and what had been written of an interrupted one. */
  save(messages: ModelMessage[]): Promise<void>
}

/** Reasoning is for the step it belongs to, and some providers refuse to be given it back. */
const withoutReasoning = (message: ModelMessage): ModelMessage =>
  message.role === 'assistant' && Array.isArray(message.content)
    ? { ...message, content: message.content.filter((part) => part.type !== 'reasoning') }
    : message

export async function answer({ llm, instructions, messages, tools, signal, emit, save }: Run) {
  const provider = createOpenAICompatible({
    name: 'llm',
    baseURL: llm.baseUrl,
    apiKey: llm.apiKey,
    includeUsage: true,
  })
  const conversation = [...messages]
  let spent = 0
  let written = false
  for (let step = 1; step <= maxSteps; step++) {
    let text = ''
    try {
      const last = step === maxSteps || spent >= tokenBudget
      const result = streamText({
        model: provider(llm.model),
        instructions,
        messages: conversation,
        tools,
        toolChoice: last ? 'none' : 'auto',
        maxOutputTokens: maxAnswerTokens,
        abortSignal: signal,
        // The default prints the request, which holds what was asked and read. Failures are thrown below.
        onError: () => {},
      })
      for await (const part of result.stream) {
        if (part.type === 'text-delta') {
          // Text of a later step starts a paragraph of its own.
          emit({ type: 'text', delta: !text && written ? `\n\n${part.text}` : part.text })
          text += part.text
          written = true
        } else if (part.type === 'tool-call') emit({ type: 'step', tool: part.toolName })
        else if (part.type === 'error') throw part.error
        else if (part.type === 'abort') throw signal.reason
      }
      const produced = await result.responseMessages
      conversation.push(...produced)
      await save(produced.map(withoutReasoning))
      spent += (await result.usage).totalTokens ?? 0
      if (last || (await result.finishReason) !== 'tool-calls') return
    } catch (error) {
      if (text) await save([{ role: 'assistant', content: text }])
      throw error
    }
  }
}
