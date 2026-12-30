import { Response } from 'express';
import { ZodError } from 'zod';
import { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { OrganizationRequest } from '../middleware/organization-context.middleware';
import { ConflictError, ForbiddenError, NotFoundError, TeamService } from '../services/team.service';
import { UserRepository } from '../db/repositories/user.repository';
import { logger } from '../utils/logger';
import { InvitationTokenSchema, InviteMemberSchema, MembershipIdSchema, UpdateMemberRoleSchema } from '../validators/team.validator';

function handleError(res: Response, error: unknown, context: string): void {
  if (error instanceof ZodError) {
    res.status(400).json({ success: false, error: 'Validation failed', code: 'VALIDATION_ERROR', details: error.issues });
    return;
  }
  if (error instanceof ForbiddenError) {
    res.status(403).json({ success: false, error: error.message });
    return;
  }
  if (error instanceof NotFoundError) {
    res.status(404).json({ success: false, error: error.message });
    return;
  }
  if (error instanceof ConflictError) {
    res.status(409).json({ success: false, error: error.message });
    return;
  }
  // Anything else is a fault: log it, and do not leak details to the client.
  logger.error({ error }, context);
  res.status(500).json({ success: false, error: 'Internal server error' });
}

// The organization routes sit behind requireOrganizationRole, so `organizationActor` is always set.
function actorOf(req: OrganizationRequest) {
  if (!req.organizationActor) throw new Error('organization context middleware is missing');
  return req.organizationActor;
}

export class TeamController {
  static async listOrganizations(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const organizations = await TeamService.listMyOrganizations(req.user!.id);
      res.json({ success: true, data: { organizations } });
    } catch (error) {
      handleError(res, error, 'Failed to list organizations');
    }
  }

  static async getOrganization(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await TeamService.getOrganizationDetails(actorOf(req)) });
    } catch (error) {
      handleError(res, error, 'Failed to load workspace');
    }
  }

  static async invite(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { email, role } = InviteMemberSchema.parse(req.body);
      const invited = await TeamService.invite(actorOf(req), email, role);
      res.status(201).json({ success: true, data: { ...invited.membership, invitationLink: invited.invitationLink, emailDelivered: invited.emailDelivered } });
    } catch (error) {
      handleError(res, error, 'Failed to invite member');
    }
  }

  static async updateRole(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { membershipId } = MembershipIdSchema.parse(req.params);
      const { role } = UpdateMemberRoleSchema.parse(req.body);
      const membership = await TeamService.updateRole(actorOf(req), membershipId, role);
      res.json({ success: true, data: membership });
    } catch (error) {
      handleError(res, error, 'Failed to update member role');
    }
  }

  static async removeMember(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { membershipId } = MembershipIdSchema.parse(req.params);
      await TeamService.removeMember(actorOf(req), membershipId);
      res.json({ success: true });
    } catch (error) {
      handleError(res, error, 'Failed to remove member');
    }
  }

  // --- invitations addressed to the signed-in user (routes sit behind requireVerifiedEmail) ---

  private static async currentEmail(req: AuthenticatedRequest): Promise<string> {
    const user = await UserRepository.findById(req.user!.id);
    if (!user) throw new NotFoundError('User not found');
    return user.email;
  }

  static async listMyInvitations(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const invitations = await TeamService.listMyInvitations(await TeamController.currentEmail(req));
      res.json({ success: true, data: { invitations } });
    } catch (error) {
      handleError(res, error, 'Failed to list invitations');
    }
  }

  static async lookupInvitation(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { token } = InvitationTokenSchema.parse(req.query);
      const invitation = await TeamService.lookupInvitation(await TeamController.currentEmail(req), token);
      res.json({ success: true, data: invitation });
    } catch (error) {
      handleError(res, error, 'Failed to look up invitation');
    }
  }

  static async acceptInvitation(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { token } = InvitationTokenSchema.parse(req.body);
      const email = await TeamController.currentEmail(req);
      const accepted = await TeamService.acceptInvitation(req.user!.id, email, token);
      res.json({ success: true, data: accepted });
    } catch (error) {
      handleError(res, error, 'Failed to accept invitation');
    }
  }

  static async declineInvitation(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { membershipId } = MembershipIdSchema.parse(req.params);
      await TeamService.declineInvitation(await TeamController.currentEmail(req), membershipId);
      res.json({ success: true });
    } catch (error) {
      handleError(res, error, 'Failed to decline invitation');
    }
  }
}
