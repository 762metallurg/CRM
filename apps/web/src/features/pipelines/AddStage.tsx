import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { inputClass, parseName, parseProbability } from './EditField.tsx'

const blank = { name: '', probability: '50' }

/** "+ Stage", which turns into one row to fill in. */
export function AddStage({ onAdd }: { onAdd: (stage: { name: string; probability: number }) => Promise<unknown> }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<typeof blank | null>(null)
  const [error, setError] = useState<'nameRequired' | 'probabilityInvalid'>()
  const opener = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const open = draft !== null

  useEffect(() => {
    if (wasOpen.current && !open) opener.current?.focus()
    wasOpen.current = open
  }, [open])

  const close = () => {
    setDraft(null)
    setError(undefined)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!draft) return
    const name = parseName(draft.name)
    const probability = parseProbability(draft.probability)
    if (name === null) return setError('nameRequired')
    if (probability === null) return setError('probabilityInvalid')
    close()
    try {
      await onAdd({ name, probability: Number(probability) })
    } catch {
      // Refused: bring back what was typed.
      setDraft((current) => current ?? draft)
    }
  }

  if (!draft)
    return (
      <Button ref={opener} variant="ghost" className="mt-2" onClick={() => setDraft(blank)}>
        {t('pipeline.addStage')}
      </Button>
    )

  const field = (key: keyof typeof blank) => ({
    value: draft[key],
    className: inputClass,
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => {
      setDraft({ ...draft, [key]: event.target.value })
      setError(undefined)
    },
  })

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        }
      }}
      className="mt-3 flex flex-wrap items-center gap-2 sm:pl-9"
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: the field appears because the user asked to type in it.
        autoFocus
        {...field('name')}
        maxLength={100}
        aria-label={t('pipeline.newStageName')}
        placeholder={t('pipeline.newStageName')}
        aria-invalid={error === 'nameRequired' || undefined}
        style={{ flex: '1 1 12rem', width: 'auto' }}
      />
      <input
        {...field('probability')}
        inputMode="numeric"
        maxLength={4}
        aria-label={t('pipeline.newStageProbability')}
        aria-invalid={error === 'probabilityInvalid' || undefined}
        style={{ width: '5.5rem' }}
      />
      <Button type="submit">{t('pipeline.addStageSubmit')}</Button>
      <Button variant="ghost" onClick={close}>
        {t('pipeline.cancel')}
      </Button>
      {error && (
        <p role="alert" className="w-full text-xs text-danger">
          {t(`pipeline.${error}`)}
        </p>
      )}
    </form>
  )
}
