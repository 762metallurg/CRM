import { lazy, Suspense, useEffect, useState } from 'react'
import { loadAssistantPanel, resetAssistant, useAssistant } from './store.ts'

const Panel = lazy(loadAssistantPanel)

/** The panel, once it has been asked for. Render once, in the signed-in app. */
export function Assistant() {
  const { open } = useAssistant()
  const [used, setUsed] = useState(false)
  if (open && !used) setUsed(true)
  useEffect(() => resetAssistant, [])
  if (!used) return null
  return (
    <Suspense>
      <Panel />
    </Suspense>
  )
}
