import { Search } from 'lucide-react'
import { type Ref, useEffect, useRef, useState } from 'react'

interface Props {
  ref?: Ref<HTMLInputElement>
  label: string
  value: string
  /** Called once typing pauses. */
  onChange: (value: string) => void
}

export function SearchBox({ ref, label, value, onChange }: Props) {
  const [text, setText] = useState(value)
  const sent = useRef(value)
  const latest = useRef(onChange)
  latest.current = onChange

  // Follow the URL when it changes some other way (back button, "clear filters"), not our own updates.
  useEffect(() => {
    if (value === sent.current) return
    sent.current = value
    setText(value)
  }, [value])

  useEffect(() => {
    if (text === sent.current) return
    const timer = setTimeout(() => {
      sent.current = text
      latest.current(text)
    }, 250)
    return () => clearTimeout(timer)
  }, [text])

  return (
    <div className="relative w-full sm:w-72">
      <Search
        size={16}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
      />
      <input
        ref={ref}
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={200}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="min-h-9 w-full rounded-lg border border-control bg-surface pr-3 pl-9 text-sm"
      />
    </div>
  )
}
