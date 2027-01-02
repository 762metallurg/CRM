import * as assistantText from '../features/assistant/locales.uk.ts'
import * as automationText from '../features/automations/locales.uk.ts'
import * as commandText from '../features/command/locales.uk.ts'
import * as companiesText from '../features/companies/locales.uk.ts'
import * as contactsText from '../features/contacts/locales.uk.ts'
import * as dealsText from '../features/deals/locales.uk.ts'
import * as demoText from '../features/demo/locales.uk.ts'
import * as exportText from '../features/export/locales.uk.ts'
import * as csvText from '../features/import/locales.uk.ts'
import * as inboxText from '../features/inbox/locales.uk.ts'
import * as integrationsText from '../features/integrations/locales.uk.ts'
import * as mailText from '../features/mail/locales.uk.ts'
import * as meetingsText from '../features/meetings/locales.uk.ts'
import * as pipelinesText from '../features/pipelines/locales.uk.ts'
import * as recordText from '../features/record/locales.uk.ts'
import * as reportsText from '../features/reports/locales.uk.ts'
import * as searchText from '../features/search/locales.uk.ts'
import * as tasksText from '../features/tasks/locales.uk.ts'
import * as teamText from '../features/team/locales.uk.ts'
import * as todayText from '../features/today/locales.uk.ts'
import type { en } from './en.ts'

// Ukrainian has its own plural forms, so keys ending in a plural suffix differ from English.
type Translation<T> = { [K in keyof T]: T[K] extends string ? string : Translation<T[K]> }
type AuthKeys = Translation<typeof en.auth> & {
  passwordHint_few: string
  passwordHint_many: string
  errors: { passwordTooLong_few: string; passwordTooLong_many: string }
}

// Feature dictionaries are typed by their own files; locales.test.ts checks that both languages match.
type FeatureKeys = {
  contacts: typeof contactsText.uk
  companies: typeof companiesText.uk
  record: typeof recordText.uk
  csv: typeof csvText.uk
  search: typeof searchText.uk
}

export const uk: Omit<Translation<typeof en>, 'auth' | keyof FeatureKeys> & { auth: AuthKeys } & FeatureKeys = {
  contacts: contactsText.uk,
  companies: companiesText.uk,
  record: recordText.uk,
  reports: reportsText.uk,
  csv: csvText.uk,
  export: exportText.uk,
  search: searchText.uk,
  demo: demoText.uk,
  deals: dealsText.uk,
  tasks: tasksText.uk,
  pipeline: pipelinesText.uk,
  integrations: integrationsText.uk,
  agenda: todayText.uk,
  command: commandText.uk,
  inbox: inboxText.uk,
  meetings: meetingsText.uk,
  mail: mailText.uk,
  team: teamText.uk,
  automation: automationText.uk,
  assistant: assistantText.uk,
  nav: {
    today: 'Сьогодні',
    inbox: 'Вхідні',
    deals: 'Угоди',
    contacts: 'Контакти',
    companies: 'Компанії',
    tasks: 'Завдання',
    reports: 'Звіти',
    automations: 'Автоматизації',
    settings: 'Налаштування',
    main: 'Головне',
    open: 'Відкрити меню',
    close: 'Закрити меню',
    skip: 'Перейти до вмісту',
  },
  auth: {
    tagline: 'Кожен клієнт — одна нитка і зрозумілий наступний крок.',
    signInTitle: 'Вхід',
    signUpTitle: 'Створіть обліковий запис',
    name: 'Ваше імʼя',
    email: 'Електронна пошта',
    password: 'Пароль',
    passwordHint_one: 'Щонайменше {{count}} символ',
    passwordHint_few: 'Щонайменше {{count}} символи',
    passwordHint_many: 'Щонайменше {{count}} символів',
    passwordHint_other: 'Щонайменше {{count}} символу',
    signIn: 'Увійти',
    signUp: 'Зареєструватися',
    toSignUp: 'Ще немає облікового запису? Створити',
    toSignIn: 'Вже є обліковий запис? Увійти',
    signOut: 'Вийти',
    signOutFailed: 'Не вдалося вийти, ви досі в системі. Перевірте зʼєднання й спробуйте ще раз.',
    session: {
      title: 'Сесія завершилася',
      body: 'Увійдіть знову. Введений текст залишиться на місці.',
      newTab: 'Увійти в новій вкладці (для входу через Google)',
      otherAccount: 'Увійти в інший обліковий запис',
    },
    errors: {
      invalidSignIn: 'Перевірте пошту та пароль.',
      invalidSignUp: 'Перевірте імʼя, пошту та пароль.',
      passwordTooLong_one: 'Пароль може містити щонайбільше {{count}} символ.',
      passwordTooLong_few: 'Пароль може містити щонайбільше {{count}} символи.',
      passwordTooLong_many: 'Пароль може містити щонайбільше {{count}} символів.',
      passwordTooLong_other: 'Пароль може містити щонайбільше {{count}} символу.',
      credentials: 'Неправильна пошта або пароль.',
      exists: 'Обліковий запис із цією поштою вже є. Спробуйте увійти.',
      tooMany: 'Забагато спроб. Зачекайте хвилину й спробуйте ще раз.',
      generic: 'Щось пішло не так. Перевірте зʼєднання й спробуйте ще раз.',
    },
  },
  settings: {
    language: 'Мова',
    theme: 'Тема',
    themeLight: 'Світла',
    themeDark: 'Темна',
  },
  notFound: {
    title: 'Сторінку не знайдено',
    body: 'Можливо, в адресі помилка або сторінку перемістили.',
    home: 'На головну',
  },
  app: {
    loading: 'Завантаження…',
    loadingSlow: 'Сервер прокидається. Це може тривати до хвилини.',
    failed: 'Не вдалося завантажити сторінку.',
    retry: 'Спробувати ще раз',
  },
}
