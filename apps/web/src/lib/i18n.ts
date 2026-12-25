import type { Locale } from '@nytka/shared/constants'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from '../locales/en.ts'
import { uk } from '../locales/uk.ts'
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
