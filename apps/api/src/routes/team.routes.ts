import { Router } from 'express';
import { TeamController } from '../controllers/team.controller';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { requireVerifiedEmail } from '../auth/guards/verified-email.guard';
import { requireOrganizationRole } from '../middleware/organization-context.middleware';
import { RateLimitMiddleware } from '../auth/middleware/rate-limit.middleware';

const router = Router();

router.use(JwtAuthGuard.protect);

// Organizations the caller belongs to.
router.get('/organizations', TeamController.listOrganizations);

// Everything below acts on one organization, named in the URL. requireOrganizationRole
// checks the caller's membership and role in that organization before the handler runs.
router.get('/organizations/:orgId', requireOrganizationRole('MEMBER'), TeamController.getOrganization);
router.post(
  '/organizations/:orgId/invitations',
  RateLimitMiddleware.moderate(),
  requireOrganizationRole('ADMIN'),
  TeamController.invite,
);
router.patch(
  '/organizations/:orgId/members/:membershipId/role',
  requireOrganizationRole('ADMIN'),
  TeamController.updateRole,
);
router.delete('/organizations/:orgId/members/:membershipId', requireOrganizationRole('ADMIN'), TeamController.removeMember);

// Invitations addressed to the caller. Accepting proves "this email is mine", so the
// account's email must be verified first.
router.get('/invitations', requireVerifiedEmail, TeamController.listMyInvitations);
router.get('/invitations/lookup', requireVerifiedEmail, TeamController.lookupInvitation);
router.post('/invitations/accept', RateLimitMiddleware.strict(), requireVerifiedEmail, TeamController.acceptInvitation);
router.post('/invitations/:membershipId/decline', RateLimitMiddleware.moderate(), requireVerifiedEmail, TeamController.declineInvitation);

export default router;
