import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'

const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium motion-safe:transition-colors disabled:opacity-60',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-ink hover:opacity-90',
        outline: 'border border-control bg-surface hover:bg-accent-soft',
        ghost: 'text-muted hover:bg-accent-soft hover:text-ink',
        link: 'text-accent underline-offset-4 hover:underline',
      },
      size: { md: 'min-h-10 px-4', sm: 'min-h-8 px-3', icon: 'size-9' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

type Props = ComponentProps<'button'> & VariantProps<typeof button>

export function Button({ className, variant, size, type = 'button', ...props }: Props) {
  return <button type={type} className={cn(button({ variant, size }), className)} {...props} />
}
