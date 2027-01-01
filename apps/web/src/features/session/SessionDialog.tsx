import { signInSchema } from '@nytka/shared'
import { Dialog } from 'radix-ui'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { Field } from '../../components/ui/field.tsx'
import { authClient } from '../../lib/auth.ts'
import { setSessionEnded } from '../../lib/session.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'

type Problem = 'credentials' | 'tooMany' | 'generic'

/** Signing in again over the page as it was left, so that nothing typed there is lost. */
export default function SessionDialog() {
  const { t } = useTranslation()
  const [me] = useState(() => queryClient.getQueryData(trpc.identity.me.queryKey()))
  const [problem, setProblem] = useState<Problem>()
  const [pending, setPending] = useState(false)

  // A demo visitor has no password, and the copy is most likely gone.
  const demo = !!me?.demo

  /** Goes on where the person left off, if they are signed in again. Rejects if not. */
  const resume = useCallback(async () => {
    const now = await queryClient.fetchQuery({ ...trpc.identity.me.queryOptions(), staleTime: 0, retry: false })
    // Someone else, or the same person moved to another workspace: nothing on this page is theirs.
    if (now.user.id !== me?.user.id || now.workspace.id !== me.workspace.id) return window.location.reload()
    setSessionEnded(false)
    await queryClient.invalidateQueries()
  }, [me])

  // Signed in from another tab: noticed on the way back to this one.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') void resume().catch(() => {})
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [resume])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    const parsed = signInSchema.safeParse({ email: me?.user.email, password })
    if (!parsed.success) return setProblem('credentials')
    setProblem(undefined)
    setPending(true)
    try {
      const { error } = await authClient.signIn.email(parsed.data)
      if (error) setProblem(error.status === 429 ? 'tooMany' : error.status === 401 ? 'credentials' : 'generic')
      else await resume()
    } catch {
      setProblem('generic')
    }
    setPending(false)
  }

  return (
    // No way to close it: nothing behind it works until the person is signed in.
    <Dialog.Root open>
      <Dialog.Portal>
        {/* Blurred, as whoever is at the screen now has not shown who they are. */}
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" />
        <Dialog.Content
          onEscapeKeyDown={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            ;(event.currentTarget as HTMLElement).querySelector<HTMLElement>('input[type=password]')?.focus()
          }}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-xl border border-line bg-surface p-6"
        >
          <div>
            <Dialog.Title className="text-lg font-semibold">
              {t(demo ? 'demo.endedTitle' : 'auth.session.title')}
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-muted">
              {t(demo ? 'demo.endedBody' : 'auth.session.body')}
            </Dialog.Description>
          </div>
          {demo ? (
            <a href="/login" className="text-center text-sm text-accent underline">
              {t('demo.again')}
            </a>
          ) : (
            <>
              <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
                <Field
                  label={t('auth.email')}
                  type="email"
                  autoComplete="username"
                  value={me?.user.email ?? ''}
                  readOnly
                />
                <Field
                  label={t('auth.password')}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
                {problem && (
                  <p role="alert" className="text-sm text-danger">
                    {t(`auth.errors.${problem}`)}
                  </p>
                )}
                <Button type="submit" disabled={pending}>
                  {t('auth.signIn')}
                </Button>
              </form>
              <a href="/login" target="_blank" rel="noopener" className="text-center text-sm text-accent underline">
                {t('auth.session.newTab')}
              </a>
              <a href="/login" onClick={signOutFirst} className="text-center text-sm text-muted underline">
                {t('auth.session.otherAccount')}
              </a>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Another tab may have signed in again since, and the sign-in page would pass straight through. */
function signOutFirst(event: { preventDefault: () => void }) {
  event.preventDefault()
  void authClient
    .signOut()
    .catch(() => {})
    .then(() => window.location.assign('/login'))
}
