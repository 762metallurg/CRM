import { z } from 'zod'
import { passwordMinLength } from './constants.ts'

export * from './constants.ts'

export const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(passwordMinLength),
})

export const signUpSchema = signInSchema.extend({
  name: z.string().trim().min(1).max(100),
})
