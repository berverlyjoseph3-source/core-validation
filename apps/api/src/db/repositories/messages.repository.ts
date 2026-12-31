import { Conversation, ConversationMessage } from '@prisma/client';
import { prisma } from '../client';
import { CreateConversationInput } from '../../validators/messages.validator';

// Every query is filtered by organizationId: that, not the creator, decides who may see a row.
export class MessagesRepository {
  static listConversations(organizationId: string): Promise<Conversation[]> {
    return prisma.conversation.findMany({ where: { organizationId }, orderBy: { lastMessageAt: 'desc' }, take: 500 });
  }

  static findConversation(organizationId: string, id: string): Promise<Conversation | null> {
    return prisma.conversation.findFirst({ where: { id, organizationId } });
  }

  static createConversation(organizationId: string, userId: string, data: CreateConversationInput): Promise<Conversation> {
    return prisma.conversation.create({
      data: {
        organizationId,
        userId,
        contactName: data.contactName,
        contactEmail: data.contactEmail,
        channel: data.channel,
        avatarColor: data.avatarColor,
      },
    });
  }

  static async markRead(organizationId: string, id: string): Promise<boolean> {
    const result = await prisma.conversation.updateMany({ where: { id, organizationId }, data: { unreadCount: 0 } });
    return result.count === 1;
  }

  /** The newest 500, returned oldest first. */
  static async listMessages(organizationId: string, conversationId: string): Promise<ConversationMessage[]> {
    const newest = await prisma.conversationMessage.findMany({
      where: { organizationId, conversationId },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return newest.reverse();
  }

  static addMessage(organizationId: string, userId: string, conversationId: string, content: string): Promise<ConversationMessage> {
    const createdAt = new Date();
    return prisma.$transaction(async (tx) => {
      const message = await tx.conversationMessage.create({
        data: { organizationId, userId, conversationId, content, sender: 'USER', createdAt },
      });
      // Never move the conversation back in time when two messages are saved at once.
      await tx.conversation.updateMany({
        where: { id: conversationId, organizationId, lastMessageAt: { lt: createdAt } },
        data: { lastMessageAt: createdAt },
      });
      return message;
    });
  }
}
