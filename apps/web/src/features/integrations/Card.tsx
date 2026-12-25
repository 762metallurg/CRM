import { type ReactNode, useId } from 'react'

export function Card({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="rounded-xl border border-line bg-surface p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={id} className="font-semibold">
          {title}
        </h3>
        {badge}
      </div>
      {children}
    </section>
  )
}
