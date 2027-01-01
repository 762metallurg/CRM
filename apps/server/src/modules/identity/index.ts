export { type Auth, clientIpHeader, createAuth } from './auth.ts'
export {
  createInvite,
  inviteInfo,
  listInvites,
  lockInvite,
  markInviteAccepted,
  revokeInvite,
  revokeInvitesTo,
} from './invites.ts'
export { identityRouter } from './router.ts'
// `user` is for read-only joins that show a name, and `membership` for tests that add a teammate.
export { membership, user } from './schema.ts'
export {
  addMember,
  assertMember,
  countDemoWorkspaces,
  countMembers,
  createDemoWorkspace,
  deleteDemoUser,
  deleteWorkspace,
  demoEmailDomain,
  ensureMembership,
  listMembers,
  listTeam,
  lockMembership,
  lockWorkspace,
  type Membership,
  ownerOf,
  purgeExpiredDemos,
  removeMembership,
} from './service.ts'
