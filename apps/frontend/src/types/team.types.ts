export type MembershipRole = 'owner' | 'admin' | 'member';
export type MembershipStatus = 'invited' | 'active' | 'removed' | 'declined';

export interface Organization {
  id: string;
  name: string;
  slug: string;
}

// An organization the signed-in user belongs to, with their role in it.
export interface OrganizationSummary extends Organization {
  role: MembershipRole;
  isPersonal: boolean;
}

export interface Member {
  id: string;
  userId?: string;
  name?: string;
  email: string;
  role: MembershipRole;
  status: MembershipStatus;
  invitedAt: Date;
  joinedAt?: Date;
}

// An invitation addressed to the signed-in user.
export interface Invitation {
  id: string;
  role: MembershipRole;
  organization: { id: string; name: string };
  expiresAt?: Date;
}
