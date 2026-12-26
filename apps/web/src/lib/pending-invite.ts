// An invite link opened before signing in. Kept for this tab, so that it survives signing up, and signing in
// through another site and coming back.
const key = 'invite'

export const pendingInvite = () => sessionStorage.getItem(key)
export const keepInvite = (token: string) => sessionStorage.setItem(key, token)
export const forgetInvite = () => sessionStorage.removeItem(key)
