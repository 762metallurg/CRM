export { type Auth, clientIpHeader, createAuth } from './auth.ts'
export { identityRouter } from './router.ts'
// Read-only joins and membership checks in other modules.
export { membership, user } from './schema.ts'
export { ensureMembership, listMembers, type Membership } from './service.ts'
