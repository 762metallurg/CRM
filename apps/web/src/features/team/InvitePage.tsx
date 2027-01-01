import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher, ThemeToggle } from '../../components/Preferences.tsx'
import { Button } from '../../components/ui/button.tsx'
import { authClient } from '../../lib/auth.ts'
import { forgetInvite, onInviteOpened, pendingInvite } from '../../lib/pending-invite.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { CopyInviteLink } from './CopyInviteLink.tsx'

const refusals = [
  'WRONG_EMAIL',
  'HAS_DATA',
  'HAS_TEAM',
  'IN_ANOTHER_TEAM',
  'INVITE_EXPIRED',
  'INVITE_REVOKED',
  'INVITE_USED',
  'UNKNOWN_INVITE',
] as const

const action = 'flex min-h-10 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-ink'

/** Brings whoever signs in, by password or by Google, back here. The token waits in the tab, not in an address. */
const toInvite = { redirect: '/invite' }

/** Where an invite link leads, signed in or not. */
export function InvitePage() {
  // Stays as it was once answered and forgotten, and changes only for a newly opened link.
  const [token, setToken] = useState(pendingInvite)
  useEffect(() => onInviteOpened(setToken), [])
  // Nothing learnt about one link may carry over to another.
  return <Invitation key={token} token={token} />
}

function Invitation({ token }: { token: string | null }) {
  const { t } = useTranslation()
  useDocumentTitle(t('team.invite.title'))
  const router = useRouter()
  // Only reads: a mutation so that the token stays out of addresses.
  const info = useMutation(trpc.team.inviteInfo.mutationOptions({ meta: { leavable: true } }))
  const me = useQuery({ ...trpc.identity.me.queryOptions(), retry: false, staleTime: 0 })
  const accept = useMutation(trpc.team.accept.mutationOptions())
  const [signOutFailed, setSignOutFailed] = useState(false)
  const { mutate: look } = info

  useEffect(() => {
    if (token) look({ token })
  }, [token, look])

  // A link mangled on the way is refused before it is looked up.
  const malformed = info.error?.data?.code === 'BAD_REQUEST'
  const status = token && !malformed ? info.data?.status : 'unknown'
  // A link that no longer works must not go on bringing its holder back here.
  useEffect(() => {
    if (status && status !== 'ok') forgetInvite(token)
  }, [status, token])

  async function leave() {
    forgetInvite(token)
    await router.navigate({ to: '/' })
  }

  async function join() {
    if (!token) return
    try {
      await accept.mutateAsync({ token })
    } catch {
      return
    }
    queryClient.clear()
    await leave()
  }

  async function signOut() {
    setSignOutFailed(false)
    const { error } = await authClient.signOut().catch(() => ({ error: true }))
    if (error) return setSignOutFailed(true)
    queryClient.clear()
    await router.navigate({ to: '/login', search: toInvite })
  }

  const invited = info.data?.status === 'ok' ? info.data : undefined
  const user = me.data?.user
  // While it is being asked who is here, neither screen is right.
  const loading = (!!token && info.isIdle) || info.isPending || (!!invited && me.isPending)
  const refusal = refusals.find((code) => code === accept.error?.message)

  function body() {
    if (loading) return <p role="status">{t('team.invite.loading')}</p>
    if (info.isError && !malformed) {
      return (
        <>
          <p role="alert">{t('team.invite.failed')}</p>
          <Button onClick={() => token && look({ token })}>{t('team.retry')}</Button>
          <Button variant="link" size="sm" onClick={() => void leave()}>
            {t('team.invite.decline')}
          </Button>
        </>
      )
    }
    if (!invited) {
      const reason = status === 'expired' || status === 'revoked' || status === 'used' ? status : 'unknown'
      return (
        <>
          <p role="alert">{t(`team.invite.${reason}`)}</p>
          <Link to="/" className={action}>
            {t('team.invite.open')}
          </Link>
        </>
      )
    }
    const { email, workspaceName } = invited
    const heading = <p>{t('team.invite.join', { name: workspaceName })}</p>
    if (!user) {
      return (
        <>
          {heading}
          <p className="text-muted">{t('team.invite.signInFirst', { email })}</p>
          <Link to="/login" search={toInvite} className={action}>
            {t('team.invite.signIn')}
          </Link>
        </>
      )
    }
    const wrong = user.email.toLowerCase() !== email
    return (
      <>
        {heading}
        {wrong ? (
          <>
            <p role="alert">{t('team.invite.wrongEmail', { email, current: user.email })}</p>
            <Button onClick={() => void signOut()}>{t('team.invite.signOut')}</Button>
          </>
        ) : (
          <>
            <p className="text-muted">{t('team.invite.sharing')}</p>
            {accept.isError && (
              <p role="alert" className="text-danger">
                {t(`team.invite.errors.${refusal ?? 'generic'}`)}
              </p>
            )}
            <Button disabled={accept.isPending} onClick={() => void join()}>
              {t('team.invite.accept')}
            </Button>
          </>
        )}
        {signOutFailed && (
          <p role="alert" className="text-danger">
            {t('auth.signOutFailed')}
          </p>
        )}
        <Button variant="link" size="sm" onClick={() => void leave()}>
          {t('team.invite.decline')}
        </Button>
      </>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex justify-end gap-2 p-3">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <main className="m-auto w-full max-w-sm p-4">
        <p className="text-2xl font-semibold tracking-tight">Nytka</p>
        <div className="mt-6 flex flex-col gap-4 rounded-xl border border-line bg-surface p-6 text-sm">
          <h1 className="text-lg font-semibold">{t('team.invite.title')}</h1>
          {body()}
          {/* Not for a link that no longer works, which is forgotten. */}
          {token && !loading && (status === 'ok' || (info.isError && !malformed)) && <CopyInviteLink token={token} />}
        </div>
      </main>
    </div>
  )
}
