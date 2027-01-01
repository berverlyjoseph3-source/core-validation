import { Prisma, Membership, MembershipRole, Organization } from '@prisma/client';
import { assertSeatAvailable } from '../../billing/entitlements';
import { createHash, randomBytes } from 'crypto';
import { prisma } from '../client';
import { logger } from '../../utils/logger';
import { ConflictError, NotFoundError } from '../../services/team.errors';

const INVITATION_LIFETIME_DAYS = 7;
const MAX_CREATE_ATTEMPTS = 5;

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'workspace'
  );
}

function isUniqueViolation(error: unknown, field?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return false;
  if (!field) return true;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  return String(Array.isArray(target) ? target.join(',') : target ?? '').includes(field);
}

// Rules like "cannot remove the owner" are expected outcomes, not faults:
// log them as warnings and keep `error` for things that are actually broken.
function logFailure(error: unknown, meta: Record<string, unknown>, message: string): void {
  const expected = error instanceof ConflictError || error instanceof NotFoundError;
  if (expected) {
    logger.warn({ reason: (error as Error).message, ...meta }, message);
  } else {
    logger.error({ error, ...meta }, message);
  }
}

export type MemberWithUser = Membership & { user: { id: string; email: string; name: string | null } | null };
export type InvitationWithOrganization = Membership & { organization: { id: string; name: string } };

export class TeamRepository {
  /**
   * Every user has exactly one personal workspace, created the first time it is needed.
   *
   * Two requests can arrive at the same moment for a brand-new user. Checking first and
   * creating afterwards would let both succeed, so the database decides instead: the
   * unique `personal_owner_id` column rejects the second insert, and that request then
   * simply reads the workspace the first one created.
   */
  static async getOrCreatePersonalOrganization(userId: string): Promise<Organization> {
    try {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
      if (!user) throw new NotFoundError('User not found');
      const userName = user.name || user.email.split('@')[0];
      const baseSlug = slugify(userName);

      for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
        const existing = await prisma.organization.findUnique({ where: { personalOwnerId: userId } });
        if (existing) return existing;

        // The first try uses the plain name; later tries (after a slug clash) add a random suffix.
        const slug = attempt === 0 ? baseSlug : `${baseSlug}-${randomBytes(3).toString('hex')}`;

        try {
          return await prisma.$transaction(async (tx) => {
            const org = await tx.organization.create({
              data: { name: `${userName}'s Workspace`, slug, ownerId: userId, personalOwnerId: userId },
            });
            await tx.membership.create({
              data: { organizationId: org.id, userId, role: 'OWNER', status: 'ACTIVE', joinedAt: new Date() },
            });
            return org;
          });
        } catch (error) {
          // Lost the race for this user's workspace, or the slug is taken: go round again.
          if (isUniqueViolation(error, 'personal_owner_id') || isUniqueViolation(error, 'slug') || isUniqueViolation(error)) {
            continue;
          }
          throw error;
        }
      }
      throw new Error('Could not create the personal workspace');
    } catch (error) {
      logFailure(error, { userId }, 'Failed to get or create organization');
      throw error;
    }
  }

  /** Organizations the user is an active member of, with their role in each. */
  static async listOrganizationsForUser(userId: string) {
    return prisma.membership.findMany({
      where: { userId, status: 'ACTIVE' },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  static async findActiveMembership(organizationId: string, userId: string): Promise<Membership | null> {
    return prisma.membership.findFirst({ where: { organizationId, userId, status: 'ACTIVE' } });
  }

  static async getOrganization(organizationId: string): Promise<Organization | null> {
    return prisma.organization.findUnique({ where: { id: organizationId } });
  }

  /** Active members, plus pending invitations when `includePending` is set. */
  static async listMembers(organizationId: string, includePending: boolean): Promise<MemberWithUser[]> {
    try {
      return await prisma.membership.findMany({
        where: { organizationId, status: includePending ? { in: ['ACTIVE', 'INVITED'] } : 'ACTIVE' },
        include: { user: { select: { id: true, email: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      });
    } catch (error) {
      logFailure(error, { organizationId }, 'Failed to list members');
      throw error;
    }
  }

  /**
   * Creates or renews an invitation. The invitee is NOT added to the organization: they must
   * accept it while signed in to an account whose verified email matches. That is what stops
   * a stranger who registers with someone else's address from gaining access.
   */
  static async createInvitation(
    organizationId: string,
    invitedBy: string,
    email: string,
    role: MembershipRole,
  ): Promise<{ membership: Membership; token: string }> {
    const invitedEmail = email.toLowerCase();
    try {
      const existingUser = await prisma.user.findFirst({ where: { email: { equals: invitedEmail, mode: 'insensitive' } } });
      if (existingUser) {
        const alreadyMember = await prisma.membership.findFirst({
          where: { organizationId, userId: existingUser.id, status: 'ACTIVE' },
        });
        if (alreadyMember) throw new ConflictError('Cannot invite: this person is already a member of the workspace');
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
      // A fresh one-time token each time: renewing an invitation invalidates the previous link.
      const token = randomBytes(32).toString('base64url');
      const renewed = {
        role,
        status: 'INVITED' as const,
        userId: null,
        joinedAt: null,
        invitedBy,
        invitedAt: now,
        expiresAt,
        inviteTokenHash: hashInvitationToken(token),
      };

      // Two identical invitations can race; the unique (organization, email) key makes the loser
      // fail, and on the second pass the row exists so it becomes a plain update.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const membership = await prisma.$transaction(async (tx) => {
            await assertSeatAvailable(tx, organizationId, { countInvitations: true, exceptEmail: invitedEmail });
            return tx.membership.upsert({
              where: { organizationId_invitedEmail: { organizationId, invitedEmail } },
              create: { organizationId, invitedEmail, ...renewed },
              update: renewed,
            });
          });
          return { membership, token };
        } catch (error) {
          if (attempt === 0 && isUniqueViolation(error)) continue;
          throw error;
        }
      }
      throw new Error('Could not create the invitation');
    } catch (error) {
      logFailure(error, { organizationId, email: invitedEmail }, 'Failed to invite member');
      throw error;
    }
  }

  /** Pending, unexpired invitations addressed to this email. */
  static async listInvitationsForEmail(email: string): Promise<InvitationWithOrganization[]> {
    return prisma.membership.findMany({
      where: {
        invitedEmail: email.toLowerCase(),
        status: 'INVITED',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: { organization: { select: { id: true, name: true } } },
      orderBy: { invitedAt: 'desc' },
    });
  }

  /** The pending invitation that this one-time token belongs to, if it is addressed to this email. */
  private static async findPendingInvitationByToken(
    db: Prisma.TransactionClient | typeof prisma,
    token: string,
    email: string,
  ): Promise<InvitationWithOrganization | null> {
    return db.membership.findFirst({
      where: {
        inviteTokenHash: hashInvitationToken(token),
        invitedEmail: email.toLowerCase(),
        status: 'INVITED',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: { organization: { select: { id: true, name: true } } },
    });
  }

  /**
   * The step that actually adds someone to the organization. It is one conditional update that
   * re-checks EVERYTHING at the moment of the claim, not just at lookup time: still pending, the
   * same one-time token (so a renewed invitation kills the old link), addressed to this email,
   * and not expired. A request that raced with an expiry, a renewal, a decline or a removal
   * therefore matches nothing and gets `false`.
   */
  static async claimPendingInvitation(
    db: Prisma.TransactionClient | typeof prisma,
    claim: { membershipId: string; token: string; email: string; userId: string },
  ): Promise<boolean> {
    const now = new Date();
    const result = await db.membership.updateMany({
      where: {
        id: claim.membershipId,
        status: 'INVITED',
        inviteTokenHash: hashInvitationToken(claim.token),
        invitedEmail: claim.email.toLowerCase(),
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      data: { userId: claim.userId, status: 'ACTIVE', joinedAt: now, expiresAt: null, inviteTokenHash: null },
    });
    return result.count === 1;
  }

  /** Shows what an invitation link is for, but only to the account it was sent to. */
  static async lookupInvitation(token: string, email: string): Promise<InvitationWithOrganization | null> {
    return TeamRepository.findPendingInvitationByToken(prisma, token, email);
  }

  /**
   * Accepting needs ALL of: the one-time token from the email, a signed-in account whose verified
   * email is the invited address, and an invitation that is still pending and unexpired. The claim
   * is a single conditional update, so the same link cannot be used twice or by two people.
   */
  static async acceptInvitation(token: string, userId: string, email: string): Promise<InvitationWithOrganization> {
    try {
      return await prisma.$transaction(async (tx) => {
        const invitation = await TeamRepository.findPendingInvitationByToken(tx, token, email);
        if (!invitation) throw new NotFoundError('Invitation not found or no longer valid');
        // The plan may have lapsed since the invitation was sent.
        await assertSeatAvailable(tx, invitation.organization.id, { countInvitations: false });

        const claimed = await TeamRepository.claimPendingInvitation(tx, {
          membershipId: invitation.id,
          token,
          email,
          userId,
        });
        if (!claimed) throw new NotFoundError('Invitation not found or no longer valid');
        return invitation;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const conflict = new ConflictError('Cannot accept: you already have a membership in this workspace');
        logFailure(conflict, { userId }, 'Failed to accept invitation');
        throw conflict;
      }
      logFailure(error, { userId }, 'Failed to accept invitation');
      throw error;
    }
  }

  static async declineInvitation(membershipId: string, email: string): Promise<void> {
    const declined = await prisma.membership.updateMany({
      where: { id: membershipId, status: 'INVITED', invitedEmail: email.toLowerCase() },
      data: { status: 'DECLINED', inviteTokenHash: null },
    });
    if (declined.count !== 1) {
      const notFound = new NotFoundError('Invitation not found or no longer valid');
      logFailure(notFound, { membershipId }, 'Failed to decline invitation');
      throw notFound;
    }
  }

  /** Looks a membership up inside one organization, so ids from other organizations never match. */
  static async findMembershipInOrganization(organizationId: string, membershipId: string): Promise<Membership | null> {
    return prisma.membership.findFirst({ where: { id: membershipId, organizationId } });
  }

  static async updateRole(membershipId: string, role: MembershipRole): Promise<Membership> {
    return prisma.membership.update({ where: { id: membershipId }, data: { role } });
  }

  /** Removes an active member or revokes a pending invitation. */
  static async remove(membershipId: string): Promise<void> {
    await prisma.membership.update({ where: { id: membershipId }, data: { status: 'REMOVED', inviteTokenHash: null } });
  }
}
