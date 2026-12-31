import { Response } from 'express';
import { OrganizationRequest } from '../middleware/organization-context.middleware';
import { MessagesService } from '../services/messages.service';
import { respondWithError } from '../utils/controller-errors';
import { ConversationIdParamSchema, CreateConversationSchema, SendMessageSchema } from '../validators/messages.validator';

// These routes are mounted behind requireOrganizationRole, so `organizationActor` is always set.
function actorOf(req: OrganizationRequest) {
  if (!req.organizationActor) throw new Error('organization context middleware is missing');
  return req.organizationActor;
}

export class MessagesController {
  static async listConversations(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await MessagesService.listConversations(actorOf(req)) });
    } catch (error) {
      respondWithError(res, error, 'Failed to list conversations');
    }
  }

  static async createConversation(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const input = CreateConversationSchema.parse(req.body);
      res.status(201).json({ success: true, data: await MessagesService.createConversation(actorOf(req), input) });
    } catch (error) {
      respondWithError(res, error, 'Failed to create conversation');
    }
  }

  static async markRead(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = ConversationIdParamSchema.parse(req.params);
      await MessagesService.markRead(actorOf(req), id);
      res.json({ success: true });
    } catch (error) {
      respondWithError(res, error, 'Failed to mark conversation read');
    }
  }

  static async listMessages(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = ConversationIdParamSchema.parse(req.params);
      res.json({ success: true, data: await MessagesService.listMessages(actorOf(req), id) });
    } catch (error) {
      respondWithError(res, error, 'Failed to list messages');
    }
  }

  static async sendMessage(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = ConversationIdParamSchema.parse(req.params);
      const { content } = SendMessageSchema.parse(req.body);
      res.status(201).json({ success: true, data: await MessagesService.sendMessage(actorOf(req), id, content) });
    } catch (error) {
      respondWithError(res, error, 'Failed to save message');
    }
  }
}
