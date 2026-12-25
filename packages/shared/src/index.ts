import { z } from 'zod'

export const locales = ['uk', 'en'] as const
export type Locale = (typeof locales)[number]

export const workspaceRoles = ['owner', 'member'] as const
export type WorkspaceRole = (typeof workspaceRoles)[number]

export const passwordMinLength = 8

export const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(passwordMinLength),
})

export const signUpSchema = signInSchema.extend({
  name: z.string().trim().min(1).max(100),
})
