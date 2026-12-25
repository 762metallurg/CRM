import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { setSingleKeys, useSingleKeys } from '../../lib/shortcuts.ts'

/** The one switch for every single-key shortcut. */
export function ShortcutsToggle() {
  const { t } = useTranslation()
  const id = useId()
  const enabled = useSingleKeys()
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <label htmlFor={id} className="block text-sm">
          {t('command.singleKeys')}
        </label>
        <p id={`${id}-hint`} className="text-xs text-muted">
          {t('command.singleKeysHint')}
        </p>
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-describedby={`${id}-hint`}
        checked={enabled}
        aria-checked={enabled}
        onChange={(event) => setSingleKeys(event.target.checked)}
        className="relative h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-control before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-surface checked:bg-accent checked:before:translate-x-4 motion-safe:before:transition-transform"
      />
    </div>
  )
}
