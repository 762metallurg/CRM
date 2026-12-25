import { TRPCClientError } from '@trpc/client'
import type { inferOutput } from '@trpc/tanstack-react-query'
import type { trpc } from '../../lib/trpc.ts'

export type Contact = inferOutput<typeof trpc.contacts.get>
export type Company = inferOutput<typeof trpc.companies.get>
export type Member = inferOutput<typeof trpc.identity.members>[number]
export type TimelinePage = inferOutput<typeof trpc.timeline.list>
export type Activity = TimelinePage['items'][number]

export const undoDuration = 10_000
/** A failure nobody is looking at stays long enough to be read and copied from. */
export const lostDuration = 20_000

export const isNotFound = (error: unknown) => error instanceof TRPCClientError && error.data?.code === 'NOT_FOUND'
export const retryUnlessNotFound = (failures: number, error: unknown) => !isNotFound(error) && failures < 2
