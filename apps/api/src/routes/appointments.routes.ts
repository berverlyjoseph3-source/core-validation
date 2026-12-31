import { Router } from 'express';
import { AppointmentsController } from '../controllers/appointments.controller';

// Mounted at /api/organizations/:orgId/appointments behind requireOrganizationRole('MEMBER').
const router = Router({ mergeParams: true });

router.get('/', AppointmentsController.list);
router.post('/', AppointmentsController.create);
router.patch('/:id', AppointmentsController.update);
router.delete('/:id', AppointmentsController.remove);

export default router;
