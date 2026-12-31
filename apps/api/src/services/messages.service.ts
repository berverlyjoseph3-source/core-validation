import { MessagesRepository } from '../db/repositories/messages.repository';
import { CreateConversationInput } from '../validators/messages.validator';
import { NotFoundError } from './team.errors';
import { OrganizationActor } from './team.service';

export class MessagesService {
  static listConversations(actor: OrganizationActor) {
    return MessagesRepository.listConversations(actor.organizationId);
  }

  static createConversation(actor: OrganizationActor, input: CreateConversationInput) {
    return MessagesRepository.createConversation(actor.organizationId, actor.userId, input);
  }

  static async markRead(actor: OrganizationActor, id: string) {
    if (!(await MessagesRepository.markRead(actor.organizationId, id))) throw new NotFoundError('Conversation not found');
  }

  static async listMessages(actor: OrganizationActor, id: string) {
    await this.requireConversation(actor, id);
    return MessagesRepository.listMessages(actor.organizationId, id);
  }

  static async sendMessage(actor: OrganizationActor, id: string, content: string) {
    await this.requireConversation(actor, id);
    return MessagesRepository.addMessage(actor.organizationId, actor.userId, id, content);
  }

  private static async requireConversation(actor: OrganizationActor, id: string) {
    if (!(await MessagesRepository.findConversation(actor.organizationId, id))) {
      throw new NotFoundError('Conversation not found');
    }
  }
}
