import type { emailSendSchema } from '@nytka/shared'
import { createTRPCUntypedClient, httpLink } from '@trpc/client'

// The server's `email` router is still empty, so there is no typed procedure to call. Once `email.send` exists,
// this file gives way to `trpc.email.send.mutationOptions()`.
const client = createTRPCUntypedClient({ links: [httpLink({ url: '/trpc' })] })

export const sendEmail = (email: ReturnType<typeof emailSendSchema.parse>) => client.mutation('email.send', email)
