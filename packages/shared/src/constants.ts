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

/** Dates a person can enter. Outside these is a slip of the keyboard, such as the year 0026. */
export const minDay = '2000-01-01'
export const maxDay = '2100-12-31'
/** For a "2026-12-25"; the length keeps out five-digit years. */
export const isDayInRange = (day: string) => day.length === 10 && day >= minDay && day <= maxDay

export const currencies = ['UAH', 'USD', 'EUR'] as const
export type Currency = (typeof currencies)[number]

export const dealStatuses = ['open', 'won', 'lost'] as const
export type DealStatus = (typeof dealStatuses)[number]

export const dealSorts = ['created', 'title', 'amount', 'close'] as const
export type DealSort = (typeof dealSorts)[number]

/** In minor units: ten billion in whole money, which still fits a JavaScript number exactly. */
export const maxDealAmount = 1_000_000_000_000
export const maxPipelines = 20
export const maxStages = 20
export const maxDealContacts = 20
/** Cards one board column shows; its count and totals cover every deal in the stage. */
export const boardColumnSize = 100

export const integrationProviders = ['telegram', 'simulator'] as const
export type IntegrationProvider = (typeof integrationProviders)[number]

export const messageKinds = ['text', 'photo', 'document', 'voice', 'video', 'sticker', 'other'] as const
export type MessageKind = (typeof messageKinds)[number]

/** `sending` is a message the job has picked up and not yet reported on. */
export const messageStatuses = ['received', 'pending', 'sending', 'sent', 'failed'] as const
export type MessageStatus = (typeof messageStatuses)[number]

/** Telegram's own limit for one text message. */
export const maxMessageLength = 4096
