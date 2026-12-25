import type { ChannelKind, contactExportSchema } from '@nytka/shared'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext } from '../../platform/context.ts'
import { user } from '../identity/index.ts'
import { company, contact, contactChannel } from './schema.ts'
import { contactFilters } from './service.ts'

const orders = {
  name: [sql`${contact.name} collate "uk-x-icu"`, contact.id],
  recent: [sql`${contact.lastActivityAt} desc`, sql`${contact.id} desc`],
  created: [sql`${contact.id} desc`],
}

/** All contacts matching the filters, with every channel. One query, so it is a consistent snapshot. */
export async function exportContacts(ctx: ServiceContext, input: z.infer<typeof contactExportSchema>) {
  const rows = await ctx.db
    .select({
      name: contact.name,
      companyName: company.name,
      ownerName: user.name,
      lastActivityAt: contact.lastActivityAt,
      createdAt: contact.createdAt,
      channels: sql<[ChannelKind, string][] | null>`(select json_agg(json_build_array(${contactChannel.kind},
        ${contactChannel.value}) order by ${contactChannel.isPrimary} desc, ${contactChannel.id})
        from ${contactChannel} where ${contactChannel.contactId} = ${contact.id})`,
    })
    .from(contact)
    .leftJoin(company, and(eq(company.id, contact.companyId), isNull(company.deletedAt)))
    .leftJoin(user, eq(user.id, contact.ownerId))
    .where(contactFilters(ctx, input))
    .orderBy(...orders[input.sort])

  return rows.map(({ channels, ...row }) => {
    const of = (kind: ChannelKind) => (channels ?? []).filter(([k]) => k === kind).map(([, value]) => value)
    return { ...row, emails: of('email'), phones: of('phone'), telegrams: of('telegram') }
  })
}
