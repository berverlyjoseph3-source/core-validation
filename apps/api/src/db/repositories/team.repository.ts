import { Organization, Membership, MembershipRole } from '@prisma/client';
import { prisma } from '../client';
import { logger } from '../../utils/logger';

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'workspace'
  );
}

// Rules like "cannot remove the owner" are expected outcomes, not faults:
// log them as warnings and keep `error` for things that are actually broken.
function logFailure(error: unknown, meta: Record<string, unknown>, message: string): void {
  const expected =
    error instanceof Error && (error.message.startsWith('Cannot') || error.message === 'Membership not found');
  if (expected) {
    logger.warn({ reason: (error as Error).message, ...meta }, message);
  } else {
    logger.error({ error, ...meta }, message);
  }
}

export class TeamRepository {
  /**
   * Every user has exactly one organization they own today (no
   * multi-organization switching UI yet — that is a natural extension of
   * this model, not a redesign of it). Created lazily on first access
   * rather than at signup, so this doesn't touch the registration flow.
   */
  static async getOrCreateOwnOrganization(userId: string): Promise<Organization> {
    try {
      const existing = await prisma.organization.findFirst({ where: { ownerId: userId } });
      if (existing) return existing;

      const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
      if (!user) throw new Error('User not found');
      const userName = user.name || user.email.split('@')[0];

      const baseSlug = slugify(userName);
      let slug = baseSlug;
      let suffix = 1;
      // Guarantee slug uniqueness without a retry-on-conflict loop against the DB constraint.
      while (await prisma.organization.findUnique({ where: { slug } })) {
        slug = `${baseSlug}-${++suffix}`;
      }

      return await prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: { name: `${userName}'s Workspace`, slug, ownerId: userId },
        });
        await tx.membership.create({
          data: {
            organizationId: org.id,
            userId,
            role: 'OWNER',
            status: 'ACTIVE',
            joinedAt: new Date(),
          },
        });
        return org;
      });
    } catch (error) {
      logFailure(error, { userId }, 'Failed to get or create organization');
      throw error;
    }
  }

  static async listMembers(organizationId: string): Promise<(Membership & { user: { id: string; email: string; name: string | null } | null })[]> {
    try {
      return await prisma.membership.findMany({
        where: { organizationId, status: { not: 'REMOVED' } },
        include: { user: { select: { id: true, email: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      });
    } catch (error) {
      logFailure(error, { organizationId }, 'Failed to list members');
      throw error;
    }
  }

  static async findMembership(organizationId: string, userId: string): Promise<Membership | null> {
    try {
      return await prisma.membership.findFirst({ where: { organizationId, userId, status: 'ACTIVE' } });
    } catch (error) {
      logFailure(error, { organizationId, userId }, 'Failed to find membership');
      throw error;
    }
  }

  static async invite(organizationId: string, email: string, role: MembershipRole): Promise<Membership> {
    try {
      const existingUser = await prisma.user.findUnique({ where: { email } });

      // The owner (or anyone already in the workspace) must not get a second membership row,
      // because two rows with different roles would make their effective role unpredictable.
      if (existingUser) {
        const alreadyMember = await prisma.membership.findFirst({
          where: { organizationId, userId: existingUser.id, status: 'ACTIVE' },
        });
        if (alreadyMember) throw new Error('Cannot invite: this person is already a member of the workspace');
      }

      const status = existingUser ? 'ACTIVE' : 'INVITED';
      const joinedAt = existingUser ? new Date() : null;

      // Re-inviting a removed member must bring them back, not only change their role.
      return await prisma.membership.upsert({
        where: { organizationId_invitedEmail: { organizationId, invitedEmail: email } },
        create: { organizationId, invitedEmail: email, userId: existingUser?.id, role, status, joinedAt },
        update: { role, status, userId: existingUser?.id ?? null, joinedAt },
      });
    } catch (error) {
      logFailure(error, { organizationId, email }, 'Failed to invite member');
      throw error;
    }
  }

  /**
   * Called when someone registers: turns invitations that were sent to their email
   * before they had an account into active memberships.
   */
  static async acceptPendingInvitations(userId: string, email: string): Promise<number> {
    try {
      const result = await prisma.membership.updateMany({
        where: { invitedEmail: email.toLowerCase(), userId: null, status: 'INVITED' },
        data: { userId, status: 'ACTIVE', joinedAt: new Date() },
      });
      return result.count;
    } catch (error) {
      logFailure(error, { userId }, 'Failed to accept pending invitations');
      throw error;
    }
  }

  static async updateRole(organizationId: string, membershipId: string, role: MembershipRole): Promise<Membership> {
    try {
      const membership = await prisma.membership.findFirst({ where: { id: membershipId, organizationId } });
      if (!membership) throw new Error('Membership not found');
      if (membership.role === 'OWNER') throw new Error("Cannot change the organization owner's role");
      return await prisma.membership.update({ where: { id: membershipId }, data: { role } });
    } catch (error) {
      logFailure(error, { organizationId, membershipId, role }, 'Failed to update member role');
      throw error;
    }
  }

  static async remove(organizationId: string, membershipId: string): Promise<void> {
    try {
      const membership = await prisma.membership.findFirst({ where: { id: membershipId, organizationId } });
      if (!membership) throw new Error('Membership not found');
      if (membership.role === 'OWNER') throw new Error('Cannot remove the organization owner');
      await prisma.membership.update({ where: { id: membershipId }, data: { status: 'REMOVED' } });
    } catch (error) {
      logFailure(error, { organizationId, membershipId }, 'Failed to remove member');
      throw error;
    }
  }
}
