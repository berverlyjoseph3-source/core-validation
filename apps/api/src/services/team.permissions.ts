import type { MembershipRole } from '@prisma/client';

// Who may do what inside an organization. Kept free of database access so the
// whole rule set can be tested exhaustively.
//
//   OWNER   everything; the owner's membership cannot be changed or removed
//   ADMIN   invite members, remove members; cannot touch other admins or the owner
//   MEMBER  read-only

const RANK: Record<MembershipRole, number> = { MEMBER: 1, ADMIN: 2, OWNER: 3 };

export function hasAtLeast(actual: MembershipRole, required: MembershipRole): boolean {
  return RANK[actual] >= RANK[required];
}

export function canInvite(actor: MembershipRole, invitedRole: MembershipRole): boolean {
  if (invitedRole === 'OWNER') return false;
  if (actor === 'OWNER') return true;
  return actor === 'ADMIN' && invitedRole === 'MEMBER';
}

export function canChangeRole(actor: MembershipRole, targetCurrent: MembershipRole, newRole: MembershipRole): boolean {
  return actor === 'OWNER' && targetCurrent !== 'OWNER' && newRole !== 'OWNER';
}

export function canRemove(actor: MembershipRole, target: MembershipRole): boolean {
  if (target === 'OWNER') return false;
  if (actor === 'OWNER') return true;
  return actor === 'ADMIN' && target === 'MEMBER';
}
