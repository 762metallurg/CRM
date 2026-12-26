import { locales } from '@nytka/shared/constants'
import { Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { changeLocale } from '../lib/i18n.ts'
import { useTheme } from '../lib/theme.ts'
import { Button } from './ui/button.tsx'

const languageNames = { uk: 'Українська', en: 'English' }

export function LanguageSwitcher() {
  const { t, i18n } = useTranslation()
  return (
    <fieldset className="flex gap-1">
      <legend className="sr-only">{t('settings.language')}</legend>
      {locales.map((locale) => (
        <Button
          key={locale}
          size="sm"
          variant={i18n.language === locale ? 'outline' : 'ghost'}
          aria-pressed={i18n.language === locale}
          aria-label={languageNames[locale]}
          lang={locale}
          onClick={() => void changeLocale(locale)}
        >
          {locale.toUpperCase()}
        </Button>
      ))}
    </fieldset>
  )
}

export function ThemeToggle() {
  const { t } = useTranslation()
  const [theme, setTheme] = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const label = `${t('settings.theme')}: ${t(next === 'dark' ? 'settings.themeDark' : 'settings.themeLight')}`
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} onClick={() => setTheme(next)}>
      {theme === 'dark' ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </Button>
  )
}
