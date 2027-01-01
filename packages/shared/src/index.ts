import { z } from 'zod'
import { passwordMaxLength, passwordMinLength } from './constants.ts'

export * from './constants.ts'

export const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(passwordMinLength).max(passwordMaxLength),
})

export const signUpSchema = signInSchema.extend({
  name: z.string().trim().min(1).max(100),
})

export * from './assistant.ts'
export * from './automation.ts'
export * from './calendar.ts'
export * from './deals.ts'
export * from './google.ts'
export * from './messaging.ts'
export * from './records.ts'
export * from './reports.ts'
export * from './tasks.ts'
export * from './text.ts'
