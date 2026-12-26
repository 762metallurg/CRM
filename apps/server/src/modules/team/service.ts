// Joining and leaving a workspace: the steps that touch what several modules hold.
import { TRPCError } from '@trpc/server'
import type { ServiceContext } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import type { Events } from '../../platform/events.ts'
import { hasRecords, reassignRecords } from '../contacts/index.ts'
import { hasDeals, reassignDeals } from '../deals/index.ts'
import {
  addMember,
  countMembers,
  deleteWorkspace,
  listInvites,
  listTeam,
  lockInvite,
  lockMembership,
  lockWorkspace,
  markInviteAccepted,
  removeMembership,
  revokeInvitesTo,
} from '../identity/index.ts'
import { hasAccounts } from '../messaging/index.ts'
import { hasTasks, reassignTasks } from '../tasks/index.ts'

export async function teamOverview(ctx: ServiceContext) {
  const members = await listTeam(ctx.db, ctx.workspaceId)
  return { members, invites: await listInvites(ctx.db, ctx.workspaceId) }
}

const refused = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message })

/**
 * Makes the signed-in person a member, however they signed in. The invitation has to be for their address. Their
 * own workspace, made at their first visit, is removed if nothing was ever put into it; one that holds anything is
 * never removed or merged, and the invitation is refused instead.
 */
export async function acceptInvite(db: Db, events: Events, user: { id: string; email: string }, token: string) {
  const left = await db.transaction(async (tx) => {
    const invitation = await lockInvite(tx, token)
    if (!invitation) throw refused('UNKNOWN_INVITE')
    if (invitation.email !== user.email.toLowerCase()) throw refused('WRONG_EMAIL')
    const current = await lockMembership(tx, user.id)
    // Pressing the button twice is not an error.
    if (invitation.state === 'used' && invitation.acceptedById === user.id) {
      if (current?.workspaceId === invitation.workspaceId) return null
    }
    if (invitation.state !== 'ok') throw refused(`INVITE_${invitation.state.toUpperCase()}`)
    const { workspaceId } = invitation
    if (current?.workspaceId === workspaceId) {
      await markInviteAccepted(tx, workspaceId, invitation.id, user.id)
      return null
    }
    if (current) {
      if (current.role !== 'owner') throw refused('IN_ANOTHER_TEAM')
      await lockWorkspace(tx, current.workspaceId)
      if ((await countMembers(tx, current.workspaceId)) > 1) throw refused('HAS_TEAM')
      for (const holds of [hasRecords, hasDeals, hasTasks, hasAccounts]) {
        if (await holds(tx, current.workspaceId)) throw refused('HAS_DATA')
      }
      await deleteWorkspace(tx, current.workspaceId)
    }
    await addMember(tx, workspaceId, user.id)
    await markInviteAccepted(tx, workspaceId, invitation.id, user.id)
    return current?.workspaceId ?? null
  })
  // Their open screens were listening to the workspace they have left.
  if (left) events.drop(left, user.id)
}

/**
 * Ends the person's sessions at once and gives what they were responsible for to the owner. What they wrote and
 * did stays under their name.
 */
export async function removeMember(ctx: ServiceContext, events: Events, userId: string) {
  await ctx.db.transaction(async (tx) => {
    const current = await lockMembership(tx, userId)
    // Not the owner, who is the one asking.
    if (current?.workspaceId !== ctx.workspaceId || current.role !== 'member') {
      throw new TRPCError({ code: 'NOT_FOUND' })
    }
    const member = (await listTeam(tx, ctx.workspaceId)).find((one) => one.id === userId)
    await removeMembership(tx, ctx.workspaceId, userId)
    // Nor can an older link bring them back.
    if (member) await revokeInvitesTo(tx, ctx.workspaceId, member.email)
    await reassignRecords(tx, ctx.workspaceId, userId, ctx.userId)
    await reassignDeals(tx, ctx.workspaceId, userId, ctx.userId)
    await reassignTasks(tx, ctx.workspaceId, userId, ctx.userId)
  })
  events.drop(ctx.workspaceId, userId)
}
