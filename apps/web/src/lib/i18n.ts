import { type Locale, locales } from '@nytka/shared/constants'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from '../locales/en.ts'
import { uk } from '../locales/uk.ts'

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof en }
  }
}

const isLocale = (value: string | null): value is Locale => locales.includes(value as Locale)

function initialLocale(): Locale {
  const stored = localStorage.getItem('locale')
  if (isLocale(stored)) return stored
  return navigator.languages.some((l) => l.startsWith('uk')) ? 'uk' : 'en'
}

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
  localStorage.setItem('locale', language)
})

void i18n.use(initReactI18next).init({
  lng: initialLocale(),
  fallbackLng: 'en',
  resources: { en: { translation: en }, uk: { translation: uk } },
  interpolation: { escapeValue: false },
})

export { i18n }
