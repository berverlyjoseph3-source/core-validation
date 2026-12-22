import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { apiClient } from '../api/client';
import type { Organization, Member, MembershipRole } from '../types/team.types';

// The API client rejects with a plain { message, code, status } object rather than an Error,
// so read `message` from any object instead of testing for `instanceof Error`.
const errorMessage = (err: unknown, fallback: string): string => {
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
};

const toOrganization = (o: any): Organization => ({ id: o.id, name: o.name, slug: o.slug });

const toMember = (m: any): Member => ({
  id: m.id,
  userId: m.userId ?? undefined,
  name: m.user?.name ?? undefined,
  email: m.user?.email ?? m.invitedEmail,
  role: m.role.toLowerCase() as MembershipRole,
  status: m.status.toLowerCase(),
  invitedAt: new Date(m.invitedAt),
  joinedAt: m.joinedAt ? new Date(m.joinedAt) : undefined,
});

interface TeamState {
  organization: Organization | null;
  members: Member[];
  isLoading: boolean;
  error: string | null;

  fetchWorkspace: () => Promise<void>;
  inviteMember: (email: string, role: 'admin' | 'member') => Promise<boolean>;
  updateRole: (membershipId: string, role: 'admin' | 'member') => Promise<void>;
  removeMember: (membershipId: string) => Promise<void>;
}

export const useTeamStore = create<TeamState>()(
  devtools(
    (set, get) => ({
      organization: null,
      members: [],
      isLoading: false,
      error: null,

      fetchWorkspace: async () => {
        set({ isLoading: true, error: null });
        try {
          const res = await apiClient.get<{ organization: any; members: any[] }>('/api/team');
          if (!res.success || !res.data) throw new Error(res.error || 'Failed to load workspace');
          set({
            organization: toOrganization(res.data.organization),
            members: res.data.members.map(toMember),
            isLoading: false,
          });
        } catch (err) {
          set({ isLoading: false, error: errorMessage(err, 'Failed to load workspace') });
        }
      },

      inviteMember: async (email, role) => {
        try {
          const res = await apiClient.post<any>('/api/team/invite', { email, role: role.toUpperCase() });
          if (!res.success || !res.data) throw new Error(res.error || 'Failed to invite member');
          set((s) => ({ members: [...s.members, toMember(res.data)] }));
          return true;
        } catch (err) {
          set({ error: errorMessage(err, 'Failed to invite member') });
          return false;
        }
      },

      updateRole: async (membershipId, role) => {
        try {
          const res = await apiClient.patch<any>(`/api/team/members/${membershipId}/role`, { role: role.toUpperCase() });
          if (!res.success) throw new Error(res.error || 'Failed to update role');
          set((s) => ({ members: s.members.map((m) => (m.id === membershipId ? { ...m, role } : m)) }));
        } catch (err) {
          set({ error: errorMessage(err, 'Failed to update role') });
        }
      },

      removeMember: async (membershipId) => {
        try {
          await apiClient.delete(`/api/team/members/${membershipId}`);
          set((s) => ({ members: s.members.filter((m) => m.id !== membershipId) }));
        } catch (err) {
          set({ error: errorMessage(err, 'Failed to remove member') });
        }
      },
    }),
    { name: 'team-store' }
  )
);
