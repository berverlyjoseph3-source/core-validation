import { z } from 'zod';

export const InviteMemberSchema = z.object({
  email: z.string().email().toLowerCase(),
  role: z.enum(['ADMIN', 'MEMBER']).default('MEMBER'),
});
export type InviteMemberInput = z.infer<typeof InviteMemberSchema>;

export const MembershipIdSchema = z.object({ membershipId: z.string().uuid() });

export const UpdateMemberRoleSchema = z.object({
  role: z.enum(['ADMIN', 'MEMBER']),
});
