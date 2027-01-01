import { assistantRouter } from './modules/assistant/index.ts'
import { automationRouter } from './modules/automation/index.ts'
import { calendarRouter } from './modules/calendar/index.ts'
import { companiesRouter, contactsRouter } from './modules/contacts/index.ts'
import { dealsRouter, pipelinesRouter } from './modules/deals/index.ts'
import { googleRouter } from './modules/google/index.ts'
import { identityRouter } from './modules/identity/index.ts'
import { conversationsRouter, emailRouter, integrationsRouter } from './modules/messaging/index.ts'
import { reportsRouter } from './modules/reports/index.ts'
import { searchRouter } from './modules/search/index.ts'
import { tasksRouter } from './modules/tasks/index.ts'
import { teamRouter } from './modules/team/index.ts'
import { timelineRouter } from './modules/timeline/index.ts'
import { router } from './platform/trpc.ts'

export const appRouter = router({
  identity: identityRouter,
  contacts: contactsRouter,
  companies: companiesRouter,
  timeline: timelineRouter,
  search: searchRouter,
  pipelines: pipelinesRouter,
  deals: dealsRouter,
  tasks: tasksRouter,
  integrations: integrationsRouter,
  conversations: conversationsRouter,
  google: googleRouter,
  email: emailRouter,
  calendar: calendarRouter,
  team: teamRouter,
  automation: automationRouter,
  reports: reportsRouter,
  assistant: assistantRouter,
})

export type AppRouter = typeof appRouter
