import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'

type Problem = 'failed' | 'tooMany' | 'full'

/** One click to a private copy of sample data, without signing up. */
export function TryDemo() {
  const { t, i18n } = useTranslation()
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<Problem>()

  async function start() {
    setProblem(undefined)
    setPending(true)
    try {
      const response = await fetch('/api/demo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ locale: i18n.language }),
      })
      // Loaded afresh, so that nothing cached for somebody else is left.
      if (response.ok) return window.location.assign('/')
      setProblem(response.status === 429 ? 'tooMany' : response.status === 503 ? 'full' : 'failed')
    } catch {
      setProblem('failed')
    }
    setPending(false)
  }

  return (
    <div className="mt-4 flex flex-col gap-2 text-center">
      <Button variant="outline" onClick={() => void start()} disabled={pending} aria-describedby="demo-hint">
        {t(pending ? 'demo.preparing' : 'demo.try')}
      </Button>
      <p id="demo-hint" className="text-xs text-muted">
        {t('demo.hint')}
      </p>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {t(`demo.${problem}`)}
        </p>
      )}
    </div>
  )
}
