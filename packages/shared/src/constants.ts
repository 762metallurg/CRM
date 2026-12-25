// No Zod here: the first screen imports these, and schemas would pull the library into the entry chunk.
export const locales = ['uk', 'en'] as const
export type Locale = (typeof locales)[number]

export const workspaceRoles = ['owner', 'member'] as const
export type WorkspaceRole = (typeof workspaceRoles)[number]

export const passwordMinLength = 8
export const passwordMaxLength = 128
