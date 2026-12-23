import { MembershipRole } from '@prisma/client';
import { TeamRepository } from '../db/repositories/team.repository';

export class ForbiddenError extends Error {}

export class TeamService {
  static async getOwnOrganization(userId: string) {
    return TeamRepository.getOrCreateOwnOrganization(userId);
  }

  static async listMembers(userId: string) {
    const org = await TeamRepository.getOrCreateOwnOrganization(userId);
    const members = await TeamRepository.listMembers(org.id);
    return { organization: org, members };
  }

  private static async assertCanManage(organizationId: string, userId: string): Promise<void> {
    const membership = await TeamRepository.findMembership(organizationId, userId);
    if (!membership || (membership.role !== 'OWNER' && membership.role !== 'ADMIN')) {
      throw new ForbiddenError('Only workspace owners and admins can manage members');
    }
  }

  static async invite(organizationId: string, requestingUserId: string, email: string, role: MembershipRole) {
    await this.assertCanManage(organizationId, requestingUserId);
    return TeamRepository.invite(organizationId, email, role);
  }

  static async updateRole(organizationId: string, requestingUserId: string, membershipId: string, role: MembershipRole) {
    await this.assertCanManage(organizationId, requestingUserId);
    return TeamRepository.updateRole(organizationId, membershipId, role);
  }

  static async remove(organizationId: string, requestingUserId: string, membershipId: string) {
    await this.assertCanManage(organizationId, requestingUserId);
    return TeamRepository.remove(organizationId, membershipId);
  }
}
