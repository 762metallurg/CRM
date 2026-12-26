import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { authClient } from '../../lib/auth.ts'
import { texts } from './locales.ts'

type Problem = keyof (typeof texts)['en']['errors']

/** The codes a failed round trip to Google comes back with. */
const problems: Record<string, Problem> = {
  account_not_linked: 'notLinked',
  email_not_verified: 'unverified',
  access_denied: 'cancelled',
}

async function fetchOptions(): Promise<{ google: boolean }> {
  const response = await fetch('/api/sign-in-options')
  if (!response.ok) throw new Error('sign-in options')
  return response.json()
}

// Both of Telegram's apps put this object into pages opened in their own browser. Their user agents do not say
// Telegram there, so it is the only sign.
const inTelegram = () => 'TelegramWebviewProxy' in window

/**
 * The button, and what went wrong last time. No button where Google is not set up.
 * `returnTo` is the path on this site to land on once signed in.
 */
export function GoogleSignIn({ returnTo, error, invited }: { returnTo?: string; error?: string; invited?: boolean }) {
  const { i18n } = useTranslation()
  const text = texts[i18n.language === 'uk' ? 'uk' : 'en']
  const [problem, setProblem] = useState<Problem | undefined>(error ? (problems[error] ?? 'failed') : undefined)
  const [pending, setPending] = useState(false)
  const options = useQuery({ queryKey: ['sign-in-options'], queryFn: fetchOptions, staleTime: Infinity })

  // Back from Google can bring this page out of the browser's cache as it was left, with the button disabled.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => event.persisted && setPending(false)
    addEventListener('pageshow', restore)
    return () => removeEventListener('pageshow', restore)
  }, [])

  async function start() {
    setProblem(undefined)
    setPending(true)
    const back = new URL('/login', location.origin)
    if (returnTo) back.searchParams.set('redirect', returnTo)
    try {
      const result = await authClient.signIn.social({
        provider: 'google',
        callbackURL: new URL(returnTo ?? '/', location.origin).href,
        errorCallbackURL: back.href,
      })
      // On success the browser is already leaving for Google, so the button stays disabled.
      if (!result.error) return
      setProblem(result.error.status === 429 ? 'tooMany' : 'failed')
    } catch {
      setProblem('failed')
    }
    setPending(false)
  }

  return (
    <>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {text.errors[problem]}
        </p>
      )}
      {options.data?.google && (
        <>
          <Button
            variant="outline"
            onClick={() => void start()}
            disabled={pending}
            aria-describedby={inTelegram() ? 'google-hint' : undefined}
          >
            {text.button}
          </Button>
          {inTelegram() && (
            <p id="google-hint" className="text-sm text-muted">
              {invited ? text.inTelegramInvited : text.inTelegram}
            </p>
          )}
        </>
      )}
    </>
  )
}
