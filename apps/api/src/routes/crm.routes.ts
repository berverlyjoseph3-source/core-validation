import { Router } from 'express';
import { CrmController } from '../controllers/crm.controller';
import { requireOrganizationRole } from '../middleware/organization-context.middleware';

// Mounted at /api/organizations/:orgId/crm behind requireOrganizationRole('MEMBER'):
// any member of the organization can read and work with CRM data; deleting needs an admin.
const router = Router({ mergeParams: true }); // so requireOrganizationRole can read :orgId from the mount path

router.get('/overview', CrmController.getOverview);

router.get('/companies', CrmController.listCompanies);
router.post('/companies', CrmController.createCompany);

router.get('/contacts', CrmController.listContacts);
router.post('/contacts', CrmController.createContact);
router.get('/contacts/:id', CrmController.getContact);
router.patch('/contacts/:id', CrmController.updateContact);
router.delete('/contacts/:id', requireOrganizationRole('ADMIN'), CrmController.deleteContact);
router.post('/contacts/:id/activities', CrmController.addActivity);

router.get('/deals', CrmController.listDeals);
router.post('/deals', CrmController.createDeal);
router.patch('/deals/:id/stage', CrmController.moveDeal);

export default router;
