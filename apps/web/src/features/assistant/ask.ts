// Asking a question and following the reply.
import type { TimelineRecord } from '@nytka/shared'
import { i18n } from '../../lib/i18n.ts'
import { setSessionEnded } from '../../lib/session.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { readEvents } from './events.ts'
import { assistantState, holdStream, setAssistant, type Turn } from './store.ts'

export const messagesOptions = (chatId: string) => trpc.assistant.messages.queryOptions({ chatId })

/** The saved chat, read again. Undefined when it cannot be. */
const saved = (chatId: string) =>
  queryClient.fetchQuery({ ...messagesOptions(chatId), staleTime: 0, retry: false }).catch(() => undefined)

let starting = false

export async function ask(question: string, open: TimelineRecord | undefined) {
  const text = question.trim()
  if (!text || starting || assistantState().turn?.status === 'running') return
  starting = true
  const { chatId, turn: previous } = assistantState()
  let after: string | null = null
  if (chatId) {
    // After a stopped or failed reply the server holds more than was last read here.
    const messages = previous
      ? await saved(chatId)
      : queryClient.getQueryData(trpc.assistant.messages.queryKey({ chatId }))
    after = messages?.at(-1)?.id ?? null
  }
  starting = false
  // Another chat may have been opened while this one was read.
  if (assistantState().chatId !== chatId) return

  const stop = new AbortController()
  holdStream(stop)
  let turn: Turn = { question: text, after, text: '', steps: [], status: 'running' }
  setAssistant({ turn, draft: '' })
  /** False once the person has moved to another chat. */
  const change = (next: Partial<Turn>) => {
    if (assistantState().turn !== turn) return false
    turn = { ...turn, ...next }
    setAssistant({ turn })
    return true
  }
  const fail = (error: string) => change({ status: 'failed', error })

  let id = chatId
  try {
    const request: RequestInit = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chatId: chatId ?? undefined,
        text,
        open,
        locale: i18n.language,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      signal: stop.signal,
    }
    let response = await fetch('/api/assistant/chat', request)
    // A stopped reply takes the server a moment to put away: asked again at once, it is still busy.
    for (let tries = 0; response.status === 409 && tries < 5; tries++) {
      await new Promise((done) => setTimeout(done, 400))
      stop.signal.throwIfAborted()
      response = await fetch('/api/assistant/chat', request)
    }
    if (!response.ok || !response.body) {
      if (response.status === 401) setSessionEnded(true)
      const body = (await response.json().catch(() => ({}))) as { error?: string }
      fail(body.error ?? 'UNAVAILABLE')
      return
    }
    for await (const event of readEvents(response.body)) {
      if (event.type === 'chat') {
        id = event.chatId
        if (assistantState().turn === turn) setAssistant({ chatId: id })
      } else if (event.type === 'text') change({ text: turn.text + event.delta })
      else if (event.type === 'step') change({ steps: [...turn.steps, event.tool] })
      else if (event.type === 'error') fail(event.code)
      else change({ status: 'done' })
    }
    // The stream ended without saying how.
    if (turn.status === 'running') fail('NETWORK')
  } catch {
    if (stop.signal.aborted) change({ status: 'stopped' })
    else fail('NETWORK')
  } finally {
    void queryClient.invalidateQueries(trpc.assistant.chats.pathFilter())
  }

  // The finished answer is on the server now, with the records it names: show that copy.
  if (turn.status === 'done' && id && (await saved(id)) && assistantState().turn === turn) {
    setAssistant({ turn: null })
  }
}
