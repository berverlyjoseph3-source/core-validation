import { NextFunction, Response } from 'express';
import { MembershipRole } from '@prisma/client';
import { z } from 'zod';
import { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { TeamService, NotFoundError, OrganizationActor } from '../services/team.service';
import { hasAtLeast } from '../services/team.permissions';
import { logger } from '../utils/logger';

export interface OrganizationRequest extends AuthenticatedRequest {
  /** Set by requireOrganizationRole: the caller's verified membership in the organization named in the URL. */
  organizationActor?: OrganizationActor;
}

const OrganizationIdSchema = z.string().uuid();

/**
 * Names the organization a request acts on (`/organizations/:orgId/...`) and checks that the
 * caller is an active member with at least `minimumRole`.
 *
 *  - not a member, or no such organization: 404 (the same answer, so ids cannot be probed)
 *  - member with too low a role:            403
 *
 * Every organization-owned resource (CRM, documents, ...) should be mounted behind this and
 * filter its queries by `req.organizationActor.organizationId`.
 */
export function requireOrganizationRole(minimumRole: MembershipRole = 'MEMBER') {
  return async (req: OrganizationRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = OrganizationIdSchema.safeParse(req.params.orgId);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: 'Invalid organization id', code: 'VALIDATION_ERROR' });
        return;
      }
      if (!req.user) {
        res.status(401).json({ success: false, error: 'Unauthorized' });
        return;
      }

      const actor = await TeamService.getActor(parsed.data, req.user.id);
      if (!hasAtLeast(actor.role, minimumRole)) {
        res.status(403).json({ success: false, error: 'You do not have permission to do that in this workspace' });
        return;
      }

      req.organizationActor = actor;
      next();
    } catch (error) {
      if (error instanceof NotFoundError) {
        res.status(404).json({ success: false, error: 'Organization not found' });
        return;
      }
      logger.error({ error }, 'Organization context check failed');
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  };
}
