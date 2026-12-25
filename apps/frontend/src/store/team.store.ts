import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { apiClient } from '../api/client';
import type { Invitation, Member, MembershipRole, Organization, OrganizationSummary } from '../types/team.types';

// The API client rejects with a plain { message, code, status } object rather than an Error,
// so read `message` and `code` from any object instead of testing for `instanceof Error`.
const errorMessage = (err: unknown, fallback: string): string => {
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
};

const errorCode = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string'
    ? (err as { code: string }).code
    : undefined;

const lower = <T extends string>(value: string): T => value.toLowerCase() as T;

const toOrganization = (o: any): Organization => ({ id: o.id, name: o.name, slug: o.slug });

const toSummary = (o: any): OrganizationSummary => ({
  ...toOrganization(o),
  role: lower<MembershipRole>(o.role),
  isPersonal: !!o.isPersonal,
});

const toMember = (m: any): Member => ({
  id: m.id,
  userId: m.userId ?? undefined,
  name: m.user?.name ?? undefined,
  email: m.user?.email ?? m.invitedEmail,
  role: lower<MembershipRole>(m.role),
  status: lower(m.status),
  invitedAt: new Date(m.invitedAt),
  joinedAt: m.joinedAt ? new Date(m.joinedAt) : undefined,
});

const toInvitation = (i: any): Invitation => ({
  id: i.id,
  role: lower<MembershipRole>(i.role),
  organization: i.organization,
  expiresAt: i.expiresAt ? new Date(i.expiresAt) : undefined,
});

interface TeamState {
  organizations: OrganizationSummary[];
  currentOrganizationId: string | null;
  organization: Organization | null;
  myRole: MembershipRole | null;
  members: Member[];
  invitations: Invitation[];
  // Set when the account's email is not verified yet: invitations are hidden until it is.
  emailVerificationRequired: boolean;
  isLoading: boolean;
  error: string | null;

  fetchWorkspace: () => Promise<void>;
  // The organization other features (CRM, Leads...) act on: loads the user's organizations if
  // needed and returns the selected one, or null when it cannot be determined.
  ensureOrganization: () => Promise<string | null>;
  selectOrganization: (organizationId: string) => Promise<void>;
  inviteMember: (email: string, role: 'admin' | 'member') => Promise<string | null>;
  updateRole: (membershipId: string, role: 'admin' | 'member') => Promise<void>;
  removeMember: (membershipId: string) => Promise<void>;
  fetchInvitations: () => Promise<void>;
  lookupInvitation: (token: string) => Promise<Invitation | null>;
  acceptInvitation: (token: string) => Promise<boolean>;
  declineInvitation: (invitationId: string) => Promise<void>;
  resendVerification: () => Promise<boolean>;
}

export const useTeamStore = create<TeamState>()(
  devtools(
    (set, get) => {
      const orgPath = (rest = '') => `/api/team/organizations/${get().currentOrganizationId}${rest}`;

      const loadOrganizations = async (preferredId?: string | null) => {
        const res = await apiClient.get<{ organizations: any[] }>('/api/team/organizations');
        if (!res.success || !res.data) throw new Error(res.error || 'Failed to load workspaces');
        const organizations = res.data.organizations.map(toSummary);
        const keep = preferredId ?? get().currentOrganizationId;
        const current = organizations.find((o) => o.id === keep) ?? organizations.find((o) => o.isPersonal) ?? organizations[0];
        set({ organizations, currentOrganizationId: current?.id ?? null });
      };

      return {
        organizations: [],
        currentOrganizationId: null,
        organization: null,
        myRole: null,
        members: [],
        invitations: [],
        emailVerificationRequired: false,
        isLoading: false,
        error: null,

        fetchWorkspace: async () => {
          set({ isLoading: true, error: null });
          try {
            await loadOrganizations();
            if (!get().currentOrganizationId) throw new Error('No workspace found');
            const res = await apiClient.get<{ organization: any; members: any[]; myRole: string }>(orgPath());
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load workspace');
            set({
              organization: toOrganization(res.data.organization),
              myRole: lower<MembershipRole>(res.data.myRole),
              members: res.data.members.map(toMember),
              isLoading: false,
            });
          } catch (err) {
            set({ isLoading: false, error: errorMessage(err, 'Failed to load workspace') });
          }
        },

        ensureOrganization: async () => {
          if (get().currentOrganizationId) return get().currentOrganizationId;
          try {
            await loadOrganizations();
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to load workspaces') });
          }
          return get().currentOrganizationId;
        },

        selectOrganization: async (organizationId) => {
          set({ currentOrganizationId: organizationId });
          await get().fetchWorkspace();
        },

        // Returns the invitation link on success (it can be shared by hand when no email server is
        // configured), or null with `error` set.
        inviteMember: async (email, role) => {
          try {
            const res = await apiClient.post<any>(orgPath('/invitations'), { email, role: role.toUpperCase() });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to invite member');
            const { invitationLink, ...membership } = res.data;
            set((s) => ({
              error: null,
              members: [...s.members.filter((m) => m.id !== membership.id), toMember(membership)],
            }));
            return invitationLink ?? '';
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to invite member') });
            return null;
          }
        },

        updateRole: async (membershipId, role) => {
          try {
            const res = await apiClient.patch<any>(orgPath(`/members/${membershipId}/role`), { role: role.toUpperCase() });
            if (!res.success) throw new Error(res.error || 'Failed to update role');
            set((s) => ({ error: null, members: s.members.map((m) => (m.id === membershipId ? { ...m, role } : m)) }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to update role') });
          }
        },

        removeMember: async (membershipId) => {
          try {
            await apiClient.delete(orgPath(`/members/${membershipId}`));
            set((s) => ({ error: null, members: s.members.filter((m) => m.id !== membershipId) }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to remove member') });
          }
        },

        fetchInvitations: async () => {
          try {
            const res = await apiClient.get<{ invitations: any[] }>('/api/team/invitations');
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load invitations');
            set({ invitations: res.data.invitations.map(toInvitation), emailVerificationRequired: false });
          } catch (err) {
            if (errorCode(err) === 'EMAIL_NOT_VERIFIED') {
              set({ invitations: [], emailVerificationRequired: true });
            } else {
              set({ error: errorMessage(err, 'Failed to load invitations') });
            }
          }
        },

        lookupInvitation: async (token) => {
          try {
            const res = await apiClient.get<any>(`/api/team/invitations/lookup?token=${encodeURIComponent(token)}`);
            if (!res.success || !res.data) throw new Error(res.error || 'Invitation not found');
            set({ error: null, emailVerificationRequired: false });
            return toInvitation(res.data);
          } catch (err) {
            if (errorCode(err) === 'EMAIL_NOT_VERIFIED') {
              set({ emailVerificationRequired: true, error: null });
            } else {
              set({ error: errorMessage(err, 'This invitation is invalid or has expired') });
            }
            return null;
          }
        },

        acceptInvitation: async (token) => {
          try {
            const res = await apiClient.post<{ organization: { id: string } }>('/api/team/invitations/accept', { token });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to accept invitation');
            await loadOrganizations(res.data.organization.id);
            set({ error: null });
            return true;
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to accept invitation') });
            return false;
          }
        },

        declineInvitation: async (invitationId) => {
          try {
            await apiClient.post(`/api/team/invitations/${invitationId}/decline`, {});
            set((s) => ({ error: null, invitations: s.invitations.filter((i) => i.id !== invitationId) }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to decline invitation') });
          }
        },

        resendVerification: async () => {
          try {
            await apiClient.post('/api/auth/resend-verification', {});
            return true;
          } catch (err) {
            set({ error: errorMessage(err, 'Could not send the verification email') });
            return false;
          }
        },
      };
    },
    { name: 'team-store' }
  )
);
