import { Router } from 'express';
import { LeadsController } from '../controllers/leads.controller';
import { requireOrganizationRole } from '../middleware/organization-context.middleware';

// Mounted at /api/organizations/:orgId/leads behind requireOrganizationRole('MEMBER'):
// any member can work with leads; deleting needs an admin.
const router = Router({ mergeParams: true }); // so requireOrganizationRole can read :orgId from the mount path

router.get('/', LeadsController.list);
router.post('/', LeadsController.create);
router.patch('/bulk/status', LeadsController.bulkUpdateStatus);
router.post('/bulk/delete', requireOrganizationRole('ADMIN'), LeadsController.bulkDelete);
router.patch('/:id/status', LeadsController.updateStatus);
router.post('/:id/convert', LeadsController.convert);
router.delete('/:id', requireOrganizationRole('ADMIN'), LeadsController.remove);

export default router;
