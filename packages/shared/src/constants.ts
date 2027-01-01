// No Zod here: the first screen imports these, and schemas would pull the library into the entry chunk.
export const locales = ['uk', 'en'] as const
export type Locale = (typeof locales)[number]

export const workspaceRoles = ['owner', 'member'] as const
export type WorkspaceRole = (typeof workspaceRoles)[number]

/** An invite link stops working after this long. */
export const inviteLifetimeDays = 7

export const passwordMinLength = 8
export const passwordMaxLength = 128

export const channelKinds = ['email', 'phone', 'telegram'] as const
export type ChannelKind = (typeof channelKinds)[number]

/** A question to the assistant. */
export const maxAssistantTextLength = 4000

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

/** Accounts that carry chat messages through a `ChannelAdapter`. */
export const chatProviders = ['telegram', 'simulator'] as const
export type ChatProvider = (typeof chatProviders)[number]

/** `google` carries email and the calendar, through interfaces of their own. */
export const integrationProviders = [...chatProviders, 'google'] as const
export type IntegrationProvider = (typeof integrationProviders)[number]

export const messageKinds = ['text', 'photo', 'document', 'voice', 'video', 'sticker', 'other'] as const
export type MessageKind = (typeof messageKinds)[number]

/** `sending` is a message the job has picked up and not yet reported on. */
export const messageStatuses = ['received', 'pending', 'sending', 'sent', 'failed'] as const
export type MessageStatus = (typeof messageStatuses)[number]

/** Telegram's own limit for one text message. */
export const maxMessageLength = 4096

/** What a Google account may be allowed to do. A person can grant some and refuse others. */
export const googleScopes = {
  mailRead: 'https://www.googleapis.com/auth/gmail.readonly',
  mailSend: 'https://www.googleapis.com/auth/gmail.send',
  calendar: 'https://www.googleapis.com/auth/calendar.events.readonly',
} as const
export type GoogleFeature = keyof typeof googleScopes

/** How a connect attempt ended: the `google` parameter of the settings page it returns to. */
export const googleConnectResults = [
  'connected',
  'denied',
  'expired',
  'forbidden',
  'not_allowed',
  'in_use',
  'no_access',
  'failed',
] as const
export type GoogleConnectResult = (typeof googleConnectResults)[number]

/** How far back the first copy of a contact's mail goes. */
export const mailHistoryDays = 30
export const googleSyncMinutes = 2
export const maxEmailSubjectLength = 500
export const maxEmailLength = 20_000

/** Where the workspace's days begin and end. */
export const timeZone = 'Europe/Kyiv'

export const maxRuleActions = 5
export const maxRules = 50
export const maxIdleDays = 90
export const maxTaskDelayDays = 30

/** An open deal this many days without activity is listed in reports as stalled. */
export const staleDealDays = 7
/** Stage conversion looks at the deals created in this many days before the end of the month. */
export const conversionDays = 90
