import type { Locale } from '@nytka/shared/constants'
import i18n, { type BackendModule } from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { en } from '../locales/en.ts'
import { isLocale, preferredLocale } from './locale.ts'

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof en }
  }
}

function initialLocale(): Locale {
  const stored = localStorage.getItem('locale')
  if (isLocale(stored)) return stored
  return preferredLocale(navigator.languages)
}

// Each language is a chunk of its own, so the first screen carries only the one it shows.
const dictionaries: Record<Locale, () => Promise<object>> = {
  en: async () => (await import('../locales/en.ts')).en,
  uk: async () => (await import('../locales/uk.ts')).uk,
}

/** Also loads the new dictionary before `changeLanguage` switches to it. */
const lazyDictionaries: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _namespace, done) {
    dictionaries[language as Locale]().then(
      (dictionary) => done(null, dictionary as Record<string, unknown>),
      (error: Error) => done(error, false),
    )
  },
}

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
  localStorage.setItem('locale', language)
})

/** Settles when the first language is in memory. Nothing should be drawn before that. */
export const i18nReady = i18n
  .use(lazyDictionaries)
  .use(initReactI18next)
  .init({
    lng: initialLocale(),
    // Both languages have the same keys (locales.test.ts), so a fallback would only load the second one.
    fallbackLng: false,
    interpolation: { escapeValue: false },
  })

/**
 * Switches the language once its dictionary is here. One that cannot be loaded, as when offline or after a new
 * release, leaves the current language in place rather than showing keys.
 */
export async function changeLocale(locale: Locale) {
  await i18n.loadLanguages(locale)
  if (i18n.hasResourceBundle(locale, 'translation')) await i18n.changeLanguage(locale)
  // A browser may remember a failed load until the page is loaded again. Offline, loading it again would swap
  // the app and whatever was being typed for the browser's own error page.
  else if (navigator.onLine) {
    localStorage.setItem('locale', locale)
    window.location.reload()
  }
}

export { i18n }
