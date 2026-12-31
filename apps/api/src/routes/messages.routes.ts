import { Router } from 'express';
import { MessagesController } from '../controllers/messages.controller';

// Mounted at /api/organizations/:orgId/messages behind requireOrganizationRole('MEMBER').
const router = Router({ mergeParams: true });

router.get('/conversations', MessagesController.listConversations);
router.post('/conversations', MessagesController.createConversation);
router.patch('/conversations/:id/read', MessagesController.markRead);
router.get('/conversations/:id/messages', MessagesController.listMessages);
router.post('/conversations/:id/messages', MessagesController.sendMessage);

export default router;
