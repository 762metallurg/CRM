import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'

/**
 * For taking an invitation to another browser. The address no longer has the token, so "Open in Safari" loses it.
 * The token stays after the `#`, which the browser never sends anywhere.
 */
export function CopyInviteLink({ token }: { token: string }) {
  const { t } = useTranslation()
  const [result, setResult] = useState<'copied' | 'failed'>()
  const link = `${window.location.origin}/invite#${token}`

  async function copy() {
    setResult(undefined)
    try {
      // Some embedded browsers have no clipboard at all, which lands in the same place as a refusal.
      await navigator.clipboard.writeText(link)
      setResult('copied')
    } catch {
      setResult('failed')
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => void copy()}>
        {t('team.invite.copy')}
      </Button>
      <p role="status" className="text-sm text-muted empty:sr-only">
        {result === 'copied' && t('team.copied')}
        {result === 'failed' && t('team.copyFailed')}
      </p>
      {/* A textarea, so that Enter in it does not send the sign-in form around it. */}
      {result === 'failed' && (
        <textarea
          readOnly
          rows={3}
          value={link}
          aria-label={t('team.invite.link')}
          onFocus={(event) => event.target.select()}
          className="resize-none break-all rounded-lg border border-control bg-surface p-2 text-sm"
        />
      )}
    </>
  )
}
