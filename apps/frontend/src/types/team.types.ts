
export type MembershipRole = 'owner' | 'admin' | 'member';
export type MembershipStatus = 'invited' | 'active' | 'removed';

export interface Organization {
  id: string;
  name: string;
  slug: string;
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
