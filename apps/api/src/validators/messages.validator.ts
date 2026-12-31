import { z } from 'zod';

export const CreateConversationSchema = z.object({
  contactName: z.string().trim().min(1).max(255),
  contactEmail: z.string().trim().toLowerCase().email().max(255).optional(),
  channel: z.enum(['WHATSAPP', 'EMAIL', 'CHAT']),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
export type CreateConversationInput = z.infer<typeof CreateConversationSchema>;

export const SendMessageSchema = z.object({
  content: z.string().trim().min(1).max(5000),
});

export const ConversationIdParamSchema = z.object({ id: z.string().uuid() });
