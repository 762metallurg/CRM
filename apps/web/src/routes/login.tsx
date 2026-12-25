import { passwordMinLength, signInSchema, signUpSchema } from '@nytka/shared'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher, ThemeToggle } from '../components/Preferences.tsx'
import { Button } from '../components/ui/button.tsx'
import { Field } from '../components/ui/field.tsx'
import { authClient } from '../lib/auth.ts'
import { useDocumentTitle } from '../lib/title.ts'
import { queryClient } from '../lib/trpc.ts'

export const Route = createFileRoute('/login')({ component: LoginPage })

type ErrorKey = 'invalidInput' | 'credentials' | 'exists' | 'tooMany' | 'generic'

function errorKey(error: { status: number; code?: string }): ErrorKey {
  if (error.status === 429) return 'tooMany'
  if (error.code === 'INVALID_NAME') return 'invalidInput'
  if (error.code === 'INVALID_EMAIL_OR_PASSWORD') return 'credentials'
  if (error.code?.startsWith('USER_ALREADY_EXISTS')) return 'exists'
  return 'generic'
}

function LoginPage() {
  const { t } = useTranslation()
  const router = useRouter()
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn')
  const [error, setError] = useState<ErrorKey>()
  const [pending, setPending] = useState(false)
  useDocumentTitle(t(`auth.${mode}Title`))

  async function authenticate(values: Record<string, unknown>) {
    if (mode === 'signUp') {
      const parsed = signUpSchema.safeParse(values)
      return parsed.success ? authClient.signUp.email(parsed.data) : null
    }
    const parsed = signInSchema.safeParse(values)
    return parsed.success ? authClient.signIn.email(parsed.data) : null
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setError(undefined)
    setPending(true)
    try {
      const result = await authenticate(values)
      if (!result) return setError('invalidInput')
      if (result.error) return setError(errorKey(result.error))
      queryClient.clear()
      await router.navigate({ to: '/' })
    } catch {
      setError('generic')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex justify-end gap-2 p-3">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <main className="m-auto w-full max-w-sm p-4">
        <p className="text-2xl font-semibold tracking-tight">Nytka</p>
        <p className="mt-1 text-sm text-muted">{t('auth.tagline')}</p>
        <form
          onSubmit={submit}
          noValidate
          className="mt-6 flex flex-col gap-4 rounded-xl border border-line bg-surface p-6"
        >
          <h1 className="text-lg font-semibold">{t(`auth.${mode}Title`)}</h1>
          {mode === 'signUp' && <Field label={t('auth.name')} name="name" autoComplete="name" required />}
          <Field label={t('auth.email')} name="email" type="email" autoComplete="email" required />
          <Field
            label={t('auth.password')}
            name="password"
            type="password"
            autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
            hint={mode === 'signUp' ? t('auth.passwordHint', { count: passwordMinLength }) : undefined}
            required
          />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {t(`auth.errors.${error}`)}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {t(`auth.${mode}`)}
          </Button>
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setError(undefined)
              setMode(mode === 'signIn' ? 'signUp' : 'signIn')
            }}
          >
            {t(mode === 'signIn' ? 'auth.toSignUp' : 'auth.toSignIn')}
          </Button>
        </form>
      </main>
    </div>
  )
}
