// The browser's "leave this page?" question, asked only while something on screen has not reached the server.
const reasons = new Set<string>()
const warn = (event: BeforeUnloadEvent) => event.preventDefault()

/** Each source of unsent work says under its own name whether it has any now. */
export function holdPage(reason: string, hold: boolean) {
  if (hold) reasons.add(reason)
  else reasons.delete(reason)
  // Listening only when needed: a permanent listener stops some browsers from keeping the page for Back.
  if (reasons.size > 0) window.addEventListener('beforeunload', warn)
  else window.removeEventListener('beforeunload', warn)
}
