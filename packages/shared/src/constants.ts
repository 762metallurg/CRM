// No Zod here: the first screen imports these, and schemas would pull the library into the entry chunk.
export const locales = ['uk', 'en'] as const
export type Locale = (typeof locales)[number]

export const workspaceRoles = ['owner', 'member'] as const
export type WorkspaceRole = (typeof workspaceRoles)[number]

export const passwordMinLength = 8
export const passwordMaxLength = 128

export const channelKinds = ['email', 'phone', 'telegram'] as const
export type ChannelKind = (typeof channelKinds)[number]

export const pageSize = 50
export const maxPageSize = 200
export const maxBulkIds = 500
export const maxImportRows = 500
/** Emails, and separately phones, one imported row may carry. */
export const maxImportChannels = 5
export const maxContactChannels = 20

export const contactSorts = ['name', 'recent', 'created'] as const
export type ContactSort = (typeof contactSorts)[number]
