import { Router } from 'express';
import { TeamController } from '../controllers/team.controller';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

const router = Router();

router.use(JwtAuthGuard.protect);

router.get('/', TeamController.getWorkspace);
router.post('/invite', TeamController.invite);
router.patch('/members/:membershipId/role', TeamController.updateRole);
router.delete('/members/:membershipId', TeamController.remove);

export default router;
