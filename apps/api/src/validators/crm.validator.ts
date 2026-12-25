import { z } from 'zod';

// Money is stored as integer cents in a 32-bit column, so cap it below 2^31.
const MAX_CENTS = 2_000_000_000;

const email = z.string().trim().toLowerCase().email().max(255);
const uuid = z.string().uuid();

export const IdParamSchema = z.object({ id: uuid });

export const CreateCompanySchema = z.object({
  name: z.string().trim().min(1).max(255),
  domain: z.string().trim().max(255).optional(),
  industry: z.string().trim().max(120).optional(),
  size: z.enum(['STARTUP', 'SMALL', 'MEDIUM', 'ENTERPRISE']).optional(),
  location: z.string().trim().max(255).optional(),
});
export type CreateCompanyInput = z.infer<typeof CreateCompanySchema>;

export const CreateContactSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email,
  companyId: uuid.optional(),
  phone: z.string().trim().max(50).optional(),
  title: z.string().trim().max(150).optional(),
  status: z.enum(['ACTIVE', 'LEAD', 'CUSTOMER', 'CHURNED']).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
});
export type CreateContactInput = z.infer<typeof CreateContactSchema>;

// Updating may also detach the company (companyId: null).
export const UpdateContactSchema = CreateContactSchema.partial().extend({ companyId: uuid.nullable().optional() });
export type UpdateContactInput = z.infer<typeof UpdateContactSchema>;

export const CreateDealSchema = z.object({
  contactId: uuid,
  companyId: uuid.optional(),
  title: z.string().trim().min(1).max(255),
  stage: z.enum(['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']).optional(),
  valueCents: z.number().int().min(0).max(MAX_CENTS).optional(),
  currency: z.string().trim().min(3).max(10).optional(),
  probability: z.number().int().min(0).max(100).optional(),
  expectedCloseDate: z.string().datetime().optional(),
  ownerName: z.string().trim().max(150).optional(),
});
export type CreateDealInput = z.infer<typeof CreateDealSchema>;

export const MoveDealSchema = z.object({
  stage: z.enum(['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']),
});

export const AddActivitySchema = z.object({
  content: z.string().trim().min(1).max(5000),
});
