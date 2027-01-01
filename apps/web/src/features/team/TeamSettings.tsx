import type { Locale } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { Copy } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { LoadError } from '../../components/LoadError.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Field } from '../../components/ui/field.tsx'
import { cn } from '../../lib/cn.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { useIsDemo } from '../../lib/role.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'

type Member = inferOutput<typeof trpc.team.overview>['members'][number]

const card = 'rounded-xl border border-line bg-surface p-4 md:p-6'
const badge = 'rounded-full border border-line px-2.5 py-0.5 text-xs'
const row = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3'

const refresh = () =>
  Promise.all([
    queryClient.invalidateQueries(trpc.team.overview.queryFilter()),
    queryClient.invalidateQueries(trpc.identity.members.queryFilter()),
  ])

export default function TeamSettings() {
  const { t } = useTranslation()
  const team = useQuery(trpc.team.overview.queryOptions())
  const [removing, setRemoving] = useState<Member>()
  const demo = useIsDemo()
  const revoke = useMutation(
    trpc.team.revokeInvite.mutationOptions({ onSuccess: refresh, onError: () => toast.error(t('team.failed')) }),
  )
  const remove = useMutation(trpc.team.remove.mutationOptions())

  if (!team.data) {
    if (!team.isError) {
      return (
        <p role="status" className="text-sm text-muted">
          {t('team.loading')}
        </p>
      )
    }
    return <LoadError message={t('team.loadFailed')} retry={t('team.retry')} onRetry={() => void team.refetch()} />
  }

  async function confirmRemove(member: Member) {
    try {
      await remove.mutateAsync({ userId: member.id })
    } catch {
      return
    }
    setRemoving(undefined)
    toast(t('team.removed', { name: member.name }))
    // Their records and tasks have a new owner now.
    await Promise.all([refresh(), invalidateRecords()])
  }

  const { members, invites } = team.data
  return (
    <div className="flex flex-col gap-4">
      <section className={card} aria-labelledby="team-members">
        <h3 id="team-members" className="font-semibold">
          {t('team.members')}
        </h3>
        <ul className="mt-1 divide-y divide-line">
          {members.map((member) => (
            <li key={member.id} className={row}>
              <div className="min-w-0">
                <p className="truncate text-sm">{member.name}</p>
                <p className="truncate text-xs text-muted">{member.email}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={cn(badge, member.role === 'owner' && 'border-accent bg-accent-soft font-medium')}>
                  {t(`team.role.${member.role}`)}
                </span>
                {member.role === 'member' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('team.removeName', { name: member.name })}
                    onClick={() => {
                      remove.reset()
                      setRemoving(member)
                    }}
                  >
                    {t('team.remove')}
                  </Button>
                )}
              </div>
            </li>
          ))}
          {invites.map((invite) => (
            <li key={invite.id} className={row}>
              <div className="min-w-0">
                <p className="truncate text-sm">{invite.email}</p>
                <p className="text-xs text-muted">
                  <Expiry at={invite.expiresAt} />
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('team.revokeName', { email: invite.email })}
                disabled={revoke.isPending}
                onClick={() => revoke.mutate({ id: invite.id })}
              >
                {t('team.revoke')}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {demo ? <p className="text-sm text-muted">{t('demo.noInvites')}</p> : <InviteForm />}
      <p className="text-xs text-muted">{t('team.roles')}</p>

      {removing && (
        <FormDialog
          open
          onOpenChange={(open) => !open && setRemoving(undefined)}
          title={t('team.removeTitle', { name: removing.name })}
          submit={t('team.remove')}
          cancel={t('team.cancel')}
          close={t('team.close')}
          onCancel={() => setRemoving(undefined)}
          onSubmit={() => void confirmRemove(removing)}
          busy={remove.isPending}
          error={remove.isError ? t('team.failed') : undefined}
        >
          <p className="text-sm text-muted">{t('team.removeBody')}</p>
        </FormDialog>
      )}
    </div>
  )
}

function Expiry({ at }: { at: Date | string }) {
  const { t, i18n } = useTranslation()
  const date = new Intl.DateTimeFormat(i18n.language as Locale, { day: 'numeric', month: 'long' }).format(new Date(at))
  return t('team.invited', { date })
}

function InviteForm() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [invalid, setInvalid] = useState(false)
  const invite = useMutation(trpc.team.invite.mutationOptions({ onSuccess: refresh }))
  // The link is shown once: only its hash is kept.
  const [made, setMade] = useState<{ email: string; link: string }>()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const address = email.trim().toLowerCase()
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)
    setInvalid(!valid)
    if (!valid || invite.isPending) return
    setMade(undefined)
    try {
      const { token } = await invite.mutateAsync({ email: address })
      setMade({ email: address, link: `${window.location.origin}/invite#${token}` })
      setEmail('')
    } catch {
      // Said below the field.
    }
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      toast.success(t('team.copied'))
    } catch {
      toast.error(t('team.copyFailed'))
    }
  }

  const refused = invite.error?.message
  const error = invalid
    ? t('team.invalidEmail')
    : invite.isError
      ? t(
          refused === 'ALREADY_MEMBER'
            ? 'team.alreadyMember'
            : // The server is stricter about addresses than the form.
              invite.error.data?.code === 'BAD_REQUEST'
              ? 'team.invalidEmail'
              : 'team.failed',
        )
      : undefined

  return (
    <section className={card} aria-labelledby="team-invite">
      <h3 id="team-invite" className="font-semibold">
        {t('team.inviteTitle')}
      </h3>
      <form noValidate onSubmit={submit} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex-1">
          <Field
            label={t('team.email')}
            type="email"
            autoComplete="off"
            value={email}
            error={error}
            onChange={(event) => {
              setEmail(event.target.value)
              setInvalid(false)
              invite.reset()
            }}
          />
        </div>
        <Button type="submit" className="sm:mt-[1.625rem]" disabled={invite.isPending}>
          {t('team.createLink')}
        </Button>
      </form>
      {made && (
        <div className="mt-4 border-t border-line pt-4">
          <Field
            label={t('team.linkFor', { email: made.email })}
            hint={t('team.linkHint')}
            readOnly
            value={made.link}
            onFocus={(event) => event.target.select()}
          />
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void copy(made.link)}>
            <Copy size={16} aria-hidden />
            {t('team.copy')}
          </Button>
        </div>
      )}
    </section>
  )
}
