// An invite link opened before signing in. Kept for this tab, so that it survives signing up, and signing in
// through another site and coming back.
const key = 'invite'
const opened = new Set<(token: string) => void>()

export const pendingInvite = () => sessionStorage.getItem(key)

export function keepInvite(token: string) {
  sessionStorage.setItem(key, token)
  for (const listener of opened) listener(token)
}

/** Says when another link is opened while the page for one is showing. Returns how to stop listening. */
export function onInviteOpened(listener: (token: string) => void) {
  opened.add(listener)
  return () => void opened.delete(listener)
}

/** Only the one that was answered: a newer link stays. */
export function forgetInvite(token: string | null) {
  if (pendingInvite() === token) sessionStorage.removeItem(key)
}
