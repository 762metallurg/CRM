import * as assistantText from '../features/assistant/locales.en.ts'
import * as automationText from '../features/automations/locales.en.ts'
import * as commandText from '../features/command/locales.en.ts'
import * as companiesText from '../features/companies/locales.en.ts'
import * as contactsText from '../features/contacts/locales.en.ts'
import * as dealsText from '../features/deals/locales.en.ts'
import * as demoText from '../features/demo/locales.en.ts'
import * as exportText from '../features/export/locales.en.ts'
import * as csvText from '../features/import/locales.en.ts'
import * as inboxText from '../features/inbox/locales.en.ts'
import * as integrationsText from '../features/integrations/locales.en.ts'
import * as mailText from '../features/mail/locales.en.ts'
import * as meetingsText from '../features/meetings/locales.en.ts'
import * as pipelinesText from '../features/pipelines/locales.en.ts'
import * as recordText from '../features/record/locales.en.ts'
import * as reportsText from '../features/reports/locales.en.ts'
import * as searchText from '../features/search/locales.en.ts'
import * as tasksText from '../features/tasks/locales.en.ts'
import * as teamText from '../features/team/locales.en.ts'
import * as todayText from '../features/today/locales.en.ts'

export const en = {
  contacts: contactsText.en,
  companies: companiesText.en,
  record: recordText.en,
  reports: reportsText.en,
  csv: csvText.en,
  export: exportText.en,
  search: searchText.en,
  demo: demoText.en,
  deals: dealsText.en,
  tasks: tasksText.en,
  pipeline: pipelinesText.en,
  integrations: integrationsText.en,
  agenda: todayText.en,
  command: commandText.en,
  inbox: inboxText.en,
  meetings: meetingsText.en,
  mail: mailText.en,
  team: teamText.en,
  automation: automationText.en,
  assistant: assistantText.en,
  nav: {
    today: 'Today',
    inbox: 'Inbox',
    deals: 'Deals',
    contacts: 'Contacts',
    companies: 'Companies',
    tasks: 'Tasks',
    reports: 'Reports',
    automations: 'Automations',
    settings: 'Settings',
    main: 'Main',
    open: 'Open menu',
    close: 'Close menu',
    skip: 'Skip to content',
  },
  auth: {
    tagline: 'Every customer, one thread, a clear next step.',
    signInTitle: 'Sign in',
    signUpTitle: 'Create your account',
    name: 'Your name',
    email: 'Email',
    password: 'Password',
    passwordHint_one: 'At least {{count}} character',
    passwordHint_other: 'At least {{count}} characters',
    signIn: 'Sign in',
    signUp: 'Create account',
    toSignUp: 'No account yet? Create one',
    toSignIn: 'Already have an account? Sign in',
    signOut: 'Sign out',
    signOutFailed: 'Could not sign out, you are still signed in. Check your connection and try again.',
    session: {
      title: 'Your session has ended',
      body: 'Sign in again. What you typed stays where it was.',
      newTab: 'Sign in in a new tab (for Google accounts)',
      otherAccount: 'Use a different account',
    },
    errors: {
      invalidSignIn: 'Check your email and password.',
      invalidSignUp: 'Check your name, email and password.',
      passwordTooLong_one: 'The password can be at most {{count}} character long.',
      passwordTooLong_other: 'The password can be at most {{count}} characters long.',
      credentials: 'Wrong email or password.',
      exists: 'An account with this email already exists. Try signing in.',
      tooMany: 'Too many attempts. Wait a minute and try again.',
      generic: 'Something went wrong. Check your connection and try again.',
    },
  },
  settings: {
    language: 'Language',
    theme: 'Theme',
    themeLight: 'Light',
    themeDark: 'Dark',
  },
  notFound: {
    title: 'Page not found',
    body: 'The address may be mistyped, or the page has moved.',
    home: 'Go to the home page',
  },
  app: {
    loading: 'Loading…',
    loadingSlow: 'The server is waking up. This can take a minute.',
    failed: 'Could not load the page.',
    retry: 'Try again',
  },
}
