import { Membership, MembershipRole } from '@prisma/client';
import { UserRepository } from '../db/repositories/user.repository';
import { EmailService } from './email.service';
import { logger } from '../utils/logger';
import { TeamRepository } from '../db/repositories/team.repository';
import { ConflictError, ForbiddenError, NotFoundError } from './team.errors';
import { canChangeRole, canInvite, canRemove } from './team.permissions';

export { ConflictError, EmailNotVerifiedError, ForbiddenError, NotFoundError } from './team.errors';

// Proof that the caller is an active member of one organization, with their role.
// It is produced by the organization-context middleware, so service methods never
// act on an organization id the caller has not been checked against.
export interface OrganizationActor {
  userId: string;
  organizationId: string;
  role: MembershipRole;
}

// The stored token hash must never leave the server.
type PublicMembership = Omit<Membership, 'inviteTokenHash'>;
function toPublic<T extends Membership>(m: T): Omit<T, 'inviteTokenHash'> {
  const { inviteTokenHash: _hidden, ...rest } = m;
  return rest;
}

export class TeamService {
  /** The caller's organizations. Their personal workspace is created here if it does not exist yet. */
  static async listMyOrganizations(userId: string) {
    const personal = await TeamRepository.getOrCreatePersonalOrganization(userId);
    const memberships = await TeamRepository.listOrganizationsForUser(userId);
    return memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      role: m.role,
      isPersonal: m.organization.id === personal.id,
    }));
  }

  /** Resolves the caller's membership in an organization, or throws NotFound (never revealing whether it exists). */
  static async getActor(organizationId: string, userId: string): Promise<OrganizationActor> {
    const membership = await TeamRepository.findActiveMembership(organizationId, userId);
    if (!membership) throw new NotFoundError('Organization not found');
    return { userId, organizationId, role: membership.role };
  }

  static async getOrganizationDetails(actor: OrganizationActor) {
    const organization = await TeamRepository.getOrganization(actor.organizationId);
    if (!organization) throw new NotFoundError('Organization not found');
    // Pending invitations show other people's email addresses, so plain members do not see them.
    const members = await TeamRepository.listMembers(actor.organizationId, actor.role !== 'MEMBER');
    return { organization, members: members.map(toPublic), myRole: actor.role };
  }

  static async invite(
    actor: OrganizationActor,
    email: string,
    role: MembershipRole,
  ): Promise<{ membership: PublicMembership; invitationLink: string; emailDelivered: boolean }> {
    if (!canInvite(actor.role, role)) {
      throw new ForbiddenError(
        actor.role === 'MEMBER'
          ? 'Only workspace owners and admins can invite members'
          : 'Admins can only invite members; ask the owner to invite another admin',
      );
    }
    const { membership, token } = await TeamRepository.createInvitation(actor.organizationId, actor.userId, email, role);

    // The link carries the one-time token. It is emailed to the invitee, and returned to the
    // inviter too so it can be shared by hand when no mail server is configured.
    const invitationLink = `${process.env.APP_URL || ''}/invitations/accept?token=${encodeURIComponent(token)}`;
    let emailDelivered = false;
    try {
      const [organization, inviter] = await Promise.all([
        TeamRepository.getOrganization(actor.organizationId),
        UserRepository.findById(actor.userId),
      ]);
      const sent = await EmailService.sendTeamInvitation(
        email,
        inviter?.name || inviter?.email || 'A teammate',
        organization?.name || 'a workspace',
        role,
        invitationLink,
      );
      emailDelivered = sent.success;
      if (!sent.success) logger.warn({ organizationId: actor.organizationId, reason: sent.error }, 'Invitation email was not delivered');
    } catch (error) {
      // The invitation exists either way; do not fail the request because the email did not go out.
      logger.warn({ error, organizationId: actor.organizationId }, 'Invitation email could not be sent');
    }

    return { membership: toPublic(membership), invitationLink, emailDelivered };
  }

  static async updateRole(actor: OrganizationActor, membershipId: string, role: MembershipRole): Promise<PublicMembership> {
    const target = await TeamRepository.findMembershipInOrganization(actor.organizationId, membershipId);
    if (!target || target.status === 'REMOVED' || target.status === 'DECLINED') throw new NotFoundError('Membership not found');
    if (target.role === 'OWNER') throw new ConflictError("Cannot change the organization owner's role");
    if (!canChangeRole(actor.role, target.role, role)) {
      throw new ForbiddenError('Only the workspace owner can change roles');
    }
    return toPublic(await TeamRepository.updateRole(target.id, role));
  }

  static async removeMember(actor: OrganizationActor, membershipId: string): Promise<void> {
    const target = await TeamRepository.findMembershipInOrganization(actor.organizationId, membershipId);
    if (!target || target.status === 'REMOVED' || target.status === 'DECLINED') throw new NotFoundError('Membership not found');
    if (target.role === 'OWNER') throw new ConflictError('Cannot remove the organization owner');
    if (!canRemove(actor.role, target.role)) {
      throw new ForbiddenError('Admins can only remove members; ask the owner to remove an admin');
    }
    await TeamRepository.remove(target.id);
  }

  static async listMyInvitations(email: string) {
    const invitations = await TeamRepository.listInvitationsForEmail(email);
    return invitations.map((i) => ({
      id: i.id,
      role: i.role,
      invitedAt: i.invitedAt,
      expiresAt: i.expiresAt,
      organization: i.organization,
    }));
  }

  static async lookupInvitation(email: string, token: string) {
    const invitation = await TeamRepository.lookupInvitation(token, email);
    if (!invitation) throw new NotFoundError('Invitation not found or no longer valid');
    return { id: invitation.id, role: invitation.role, expiresAt: invitation.expiresAt, organization: invitation.organization };
  }

  static async acceptInvitation(userId: string, email: string, token: string) {
    const accepted = await TeamRepository.acceptInvitation(token, userId, email);
    return { id: accepted.id, role: accepted.role, organization: accepted.organization };
  }

  static async declineInvitation(email: string, membershipId: string): Promise<void> {
    await TeamRepository.declineInvitation(membershipId, email);
  }
}
