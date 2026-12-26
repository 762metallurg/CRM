import { z } from 'zod'
import { currencies, maxDealAmount, maxIdleDays, maxRuleActions, maxStages, maxTaskDelayDays } from './constants.ts'
import { uuid as id, string } from './records.ts'

const createTask = z.object({
  type: z.literal('create_task'),
  title: string().trim().min(1).max(200),
  /** `owner` is whoever is responsible for what set the rule off; for a new lead, the workspace owner. */
  assignee: z.union([z.literal('owner'), id]),
  /** 0 is the day the rule runs. */
  dueInDays: z.number().int().min(0).max(maxTaskDelayDays),
})
const createContact = z.object({ type: z.literal('create_contact') })
const createDeal = z.object({ type: z.literal('create_deal'), stageId: id })

/** Every condition given has to hold. */
const conditions = z.object({
  stageIds: z.array(id).max(maxStages).optional(),
  minAmount: z.object({ amount: z.number().int().min(0).max(maxDealAmount), currency: z.enum(currencies) }).optional(),
})

const dealActions = z.array(createTask).min(1).max(maxRuleActions)

export const ruleDefinitionSchema = z.discriminatedUnion('trigger', [
  z.object({
    trigger: z.literal('deal_idle'),
    days: z.number().int().min(1).max(maxIdleDays),
    conditions,
    actions: dealActions,
  }),
  z.object({ trigger: z.literal('deal_won'), conditions, actions: dealActions }),
  z.object({
    trigger: z.literal('telegram_lead'),
    actions: z
      .array(z.discriminatedUnion('type', [createContact, createDeal, createTask]))
      .min(1)
      .max(maxRuleActions)
      .refine((list) => {
        const count = (type: string) => list.filter((a) => a.type === type).length
        // A deal is made for the contact the rule makes.
        return count('create_contact') <= 1 && count('create_deal') <= count('create_contact')
      }, 'BAD_ACTIONS'),
  }),
])
export type RuleDefinition = z.infer<typeof ruleDefinitionSchema>
export type RuleTrigger = RuleDefinition['trigger']
export type RuleAction = RuleDefinition['actions'][number]

export const ruleCreateSchema = z.object({
  name: string().trim().min(1).max(100),
  enabled: z.boolean().default(true),
  definition: ruleDefinitionSchema,
})
export const ruleUpdateSchema = z.object({
  id,
  name: string().trim().min(1).max(100),
  definition: ruleDefinitionSchema,
})
export const ruleEnabledSchema = z.object({ id, enabled: z.boolean() })
export const ruleRunsSchema = z.object({ ruleId: id.optional() })

export const runStatuses = ['success', 'skipped', 'failed'] as const
export type RunStatus = (typeof runStatuses)[number]
/** Why a run was skipped or failed, for the screen to put into words. */
export const runReasons = [
  'amount_below',
  'stage_mismatch',
  'no_owner',
  'assignee_missing',
  'stage_missing',
  'already_linked',
  'error',
] as const
export type RunReason = (typeof runReasons)[number]
