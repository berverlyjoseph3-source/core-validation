import { z } from 'zod';

const AGENT_TYPES = ['ORCHESTRATOR', 'EMAIL', 'DRIVE', 'CONTENT', 'SOCIAL', 'CALENDAR', 'WEB', 'TASK'] as const;
const LEAD_SOURCES = ['WEBSITE', 'REFERRAL', 'COLD_OUTREACH', 'SOCIAL', 'EVENT', 'AGENT_GENERATED'] as const;
// CONVERTED is deliberately missing: a lead only becomes CONVERTED through the convert
// endpoint, which creates the contact. Setting it by hand would lose the lead without a contact.
const SETTABLE_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED'] as const;

const MAX_CENTS = 2_000_000_000;
const MAX_BULK = 200;
const uuid = z.string().uuid();

export const CreateLeadSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email: z.string().trim().toLowerCase().email().max(255),
  company: z.string().trim().max(255).optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  status: z.enum(SETTABLE_STATUSES).optional(),
  score: z.number().int().min(0).max(100).optional(),
  conversionProbability: z.number().int().min(0).max(100).optional(),
  assignedAgent: z.enum(AGENT_TYPES).optional(),
  estimatedValueCents: z.number().int().min(0).max(MAX_CENTS).optional(),
});
export type CreateLeadInput = z.infer<typeof CreateLeadSchema>;

export const LeadIdParamSchema = z.object({ id: uuid });

export const UpdateLeadStatusSchema = z.object({ status: z.enum(SETTABLE_STATUSES) });

const bulkIds = z.array(uuid).min(1).max(MAX_BULK);
export const BulkStatusSchema = z.object({ ids: bulkIds, status: z.enum(SETTABLE_STATUSES) });
export const BulkDeleteSchema = z.object({ ids: bulkIds });
