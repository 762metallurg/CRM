export { type Auth, clientIpHeader, createAuth } from './auth.ts'
export { identityRouter } from './router.ts'
// `user` is for read-only joins that show a name, and `membership` for tests that add a teammate.
export { membership, user } from './schema.ts'
export { assertMember, ensureMembership, listMembers, type Membership } from './service.ts'
