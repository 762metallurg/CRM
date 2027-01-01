import { passwordMaxLength, passwordMinLength, signInSchema, signUpSchema } from '@nytka/shared'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher, ThemeToggle } from '../components/Preferences.tsx'
import { Button } from '../components/ui/button.tsx'
import { Field } from '../components/ui/field.tsx'
import { TryDemo } from '../features/demo/TryDemo.tsx'
import { GoogleSignIn } from '../features/google-signin/GoogleSignIn.tsx'
import { CopyInviteLink } from '../features/team/CopyInviteLink.tsx'
import { authClient } from '../lib/auth.ts'
import { localPath } from '../lib/local-path.ts'
import { pendingInvite } from '../lib/pending-invite.ts'
import { useDocumentTitle } from '../lib/title.ts'
import { queryClient, trpc } from '../lib/trpc.ts'

export const Route = createFileRoute('/login')({
  // `redirect` is where to go once signed in, such as an invite link. `error` comes back from Google.
  validateSearch: (search: Record<string, unknown>): { redirect?: string; error?: string } => ({
    redirect: localPath(search.redirect),
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  async beforeLoad({ search }) {
    try {
      // Ask the server, not the cache, and do not hold the form back with retries.
      await queryClient.fetchQuery({ ...trpc.identity.me.queryOptions(), staleTime: 0, retry: false })
    } catch {
      // Signed out, offline or broken: in every case the form is the way forward.
      return
    }
    throw redirect({ href: search.redirect ?? '/' })
  },
  component: LoginPage,
})

type Mode = 'signIn' | 'signUp'
type ErrorKey = 'invalidSignIn' | 'invalidSignUp' | 'passwordTooLong' | 'credentials' | 'exists' | 'tooMany' | 'generic'

function errorKey(error: { status: number; code?: string }): ErrorKey {
  if (error.status === 429) return 'tooMany'
  if (error.code === 'INVALID_NAME') return 'invalidSignUp'
  if (error.code === 'PASSWORD_TOO_LONG') return 'passwordTooLong'
  if (error.code === 'INVALID_EMAIL_OR_PASSWORD') return 'credentials'
  if (error.code?.startsWith('USER_ALREADY_EXISTS')) return 'exists'
  return 'generic'
}

function LoginPage() {
  const { t } = useTranslation()
  const router = useRouter()
  const search = Route.useSearch()
  const [mode, setMode] = useState<Mode>('signIn')
  const [error, setError] = useState<ErrorKey>()
  const [pending, setPending] = useState(false)
  useDocumentTitle(t(`auth.${mode}Title`))
  const invite = pendingInvite()

  async function authenticate(values: Record<string, unknown>) {
    if (mode === 'signUp') {
      const parsed = signUpSchema.safeParse(values)
      return parsed.success ? authClient.signUp.email(parsed.data) : invalid(parsed.error.issues)
    }
    const parsed = signInSchema.safeParse(values)
    return parsed.success ? authClient.signIn.email(parsed.data) : invalid(parsed.error.issues)
  }

  /** Names the problem when it is one the form can explain. */
  function invalid(issues: { code?: string; path: PropertyKey[] }[]): ErrorKey {
    if (issues.some((issue) => issue.code === 'too_big' && issue.path[0] === 'password')) return 'passwordTooLong'
    return mode === 'signIn' ? 'invalidSignIn' : 'invalidSignUp'
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setError(undefined)
    setPending(true)
    try {
      const result = await authenticate(values)
      if (typeof result === 'string') return setError(result)
      if (result.error) return setError(errorKey(result.error))
      queryClient.clear()
      await router.navigate({ href: search.redirect ?? '/' })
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
              {t(`auth.errors.${error}`, { count: passwordMaxLength })}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {t(`auth.${mode}`)}
          </Button>
          <GoogleSignIn returnTo={search.redirect} error={search.error} invited={!!invite} />
          {invite && <CopyInviteLink token={invite} />}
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
        {!invite && !search.redirect && <TryDemo />}
      </main>
    </div>
  )
}
