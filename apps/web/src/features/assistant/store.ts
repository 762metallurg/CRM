// What the assistant shows. It is held outside the panel, so that closing it loses neither the chat, the typed
// text nor a reply on its way. Kept small: the navigation loads it with the first screen.
import { useSyncExternalStore } from 'react'

/** The question being answered, or one whose answer the server may not have kept. */
export interface Turn {
  question: string
  /** The last saved message before this question: what comes after it is this turn. Null in a new chat. */
  after: string | null
  text: string
  steps: string[]
  status: 'running' | 'done' | 'stopped' | 'failed'
  error?: string
}

interface State {
  open: boolean
  chatId: string | null
  turn: Turn | null
  draft: string
}

const closed: State = { open: false, chatId: null, turn: null, draft: '' }
let state = closed
let stream: AbortController | null = null
const listeners = new Set<() => void>()

export const assistantState = () => state

export function setAssistant(next: Partial<State>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useAssistant = () => useSyncExternalStore(subscribe, assistantState)

export const openAssistant = () => setAssistant({ open: true })
export const closeAssistant = () => setAssistant({ open: false })

/** The one reply that may be on its way. */
export function holdStream(next: AbortController | null) {
  stream = next
}
export function stopReply() {
  stream?.abort()
}

/** Another chat, or a new one with null. A reply still being written is stopped. */
export function showChat(chatId: string | null) {
  stopReply()
  setAssistant({ chatId, turn: null })
}

/** On signing out: the next person here starts with nothing. */
export function resetAssistant() {
  stopReply()
  setAssistant(closed)
}

/** Loaded on demand: the panel is not part of the first screen. */
export const loadAssistantPanel = () => import('./Panel.tsx')
