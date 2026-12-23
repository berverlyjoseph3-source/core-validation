import { Response } from 'express';
import { ZodError } from 'zod';
import { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { TeamService, ForbiddenError } from '../services/team.service';
import { logger } from '../utils/logger';
import { InviteMemberSchema, MembershipIdSchema, UpdateMemberRoleSchema } from '../validators/team.validator';

function handleError(res: Response, error: unknown, context: string): void {
  if (error instanceof ZodError) {
    res.status(400).json({ success: false, error: 'Validation failed', code: 'VALIDATION_ERROR', details: error.errors });
    return;
  }
  if (error instanceof ForbiddenError) {
    res.status(403).json({ success: false, error: error.message });
    return;
  }
  const message = error instanceof Error ? error.message : 'Unexpected error';
  const notFound = message === 'Membership not found' || message === 'User not found';
  const conflict = message.startsWith('Cannot');
  // The repository already logged expected rejections; only log faults here.
  if (!notFound && !conflict) logger.error({ error }, context);
  res.status(notFound ? 404 : conflict ? 409 : 500).json({ success: false, error: notFound || conflict ? message : 'Internal server error' });
}

export class TeamController {
  static async getWorkspace(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { organization, members } = await TeamService.listMembers(req.user!.id);
      res.json({ success: true, data: { organization, members } });
    } catch (error) {
      handleError(res, error, 'Failed to load workspace');
    }
  }

  static async invite(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { email, role } = InviteMemberSchema.parse(req.body);
      const org = await TeamService.getOwnOrganization(req.user!.id);
      const membership = await TeamService.invite(org.id, req.user!.id, email, role);
      res.status(201).json({ success: true, data: membership });
    } catch (error) {
      handleError(res, error, 'Failed to invite member');
    }
  }

  static async updateRole(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { membershipId } = MembershipIdSchema.parse(req.params);
      const { role } = UpdateMemberRoleSchema.parse(req.body);
      const org = await TeamService.getOwnOrganization(req.user!.id);
      const membership = await TeamService.updateRole(org.id, req.user!.id, membershipId, role);
      res.json({ success: true, data: membership });
    } catch (error) {
      handleError(res, error, 'Failed to update member role');
    }
  }

  static async remove(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { membershipId } = MembershipIdSchema.parse(req.params);
      const org = await TeamService.getOwnOrganization(req.user!.id);
      await TeamService.remove(org.id, req.user!.id, membershipId);
      res.json({ success: true });
    } catch (error) {
      handleError(res, error, 'Failed to remove member');
    }
  }
}
