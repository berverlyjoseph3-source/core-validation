import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { apiClient } from '../api/client';
import { useTeamStore } from './team.store';
import type { AssignedAgent, Lead, LeadFilters, LeadSortKey, LeadSource, LeadStatus } from '../types/leads.types';

// The API client rejects with a plain { message, code, status } object rather than an Error.
const errorMessage = (err: unknown, fallback: string): string => {
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
};

const toLead = (l: any): Lead => ({
  id: l.id,
  name: l.name,
  email: l.email,
  company: l.company ?? undefined,
  source: l.source.toLowerCase() as LeadSource,
  status: l.status.toLowerCase() as LeadStatus,
  score: l.score,
  conversionProbability: l.conversionProbability,
  assignedAgent: l.assignedAgent ? (l.assignedAgent.toLowerCase() as AssignedAgent) : undefined,
  estimatedValue: l.estimatedValueCents ?? undefined,
  lastActivityAt: l.lastActivityAt ? new Date(l.lastActivityAt) : undefined,
  createdAt: new Date(l.createdAt),
});

export interface NewLead {
  name: string;
  email: string;
  company?: string;
  source?: LeadSource;
  score?: number;
}

interface LeadsState {
  leads: Lead[];
  filters: LeadFilters;
  sortKey: LeadSortKey;
  sortDir: 'asc' | 'desc';
  selectedIds: string[];
  isLoading: boolean;
  error: string | null;
  loadedOrganizationId: string | null;

  fetchAll: () => Promise<void>;
  setSearchQuery: (q: string) => void;
  setStatusFilter: (s: LeadStatus | undefined) => void;
  setSourceFilter: (s: LeadSource | undefined) => void;
  setSort: (key: LeadSortKey) => void;

  toggleSelect: (id: string) => void;
  selectAll: (ids: string[]) => void;
  clearSelection: () => void;

  addLead: (lead: NewLead) => Promise<Lead | null>;
  bulkSetStatus: (status: Exclude<LeadStatus, 'converted'>) => Promise<void>;
  bulkDelete: () => Promise<void>;
  deleteLead: (id: string) => Promise<void>;
  // Resolves true once the server has created the contact and marked the lead converted.
  convertToContact: (id: string) => Promise<boolean>;
}

export const useLeadsStore = create<LeadsState>()(
  devtools(
    (set, get) => {
      // Every request goes to the leads of the organization currently selected in the Team store.
      const leadsPath = async (rest = ''): Promise<string> => {
        const organizationId = await useTeamStore.getState().ensureOrganization();
        if (!organizationId) throw new Error('No workspace is available');
        return `/api/organizations/${organizationId}/leads${rest}`;
      };

      return {
        leads: [],
        filters: { searchQuery: '' },
        sortKey: 'score',
        sortDir: 'desc',
        selectedIds: [],
        isLoading: false,
        error: null,
        loadedOrganizationId: null,

        fetchAll: async () => {
          set({ isLoading: true, error: null });
          try {
            const organizationId = await useTeamStore.getState().ensureOrganization();
            if (organizationId !== get().loadedOrganizationId) set({ leads: [], selectedIds: [] });
            const res = await apiClient.get<any[]>(await leadsPath());
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load leads');
            set({ leads: res.data.map(toLead), loadedOrganizationId: organizationId, isLoading: false, selectedIds: [] });
          } catch (err) {
            set({ isLoading: false, error: errorMessage(err, 'Failed to load leads') });
          }
        },

        setSearchQuery: (q) => set((s) => ({ filters: { ...s.filters, searchQuery: q } })),
        setStatusFilter: (status) => set((s) => ({ filters: { ...s.filters, status } })),
        setSourceFilter: (source) => set((s) => ({ filters: { ...s.filters, source } })),
        setSort: (key) =>
          set((s) => (s.sortKey === key ? { sortDir: s.sortDir === 'desc' ? 'asc' : 'desc' } : { sortKey: key, sortDir: 'desc' })),

        toggleSelect: (id) =>
          set((s) => ({ selectedIds: s.selectedIds.includes(id) ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id] })),
        selectAll: (ids) => set({ selectedIds: ids }),
        clearSelection: () => set({ selectedIds: [] }),

        addLead: async (lead) => {
          try {
            const res = await apiClient.post<any>(await leadsPath(), {
              name: lead.name,
              email: lead.email,
              company: lead.company || undefined,
              source: lead.source ? lead.source.toUpperCase() : undefined,
              score: lead.score,
            });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to add the lead');
            const created = toLead(res.data);
            set((s) => ({ error: null, leads: [created, ...s.leads] }));
            return created;
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to add the lead') });
            return null;
          }
        },

        // Bulk actions reload the list afterwards, so what is shown is what the server has
        // (converted leads, for example, are skipped by a bulk status change).
        bulkSetStatus: async (status) => {
          const ids = get().selectedIds;
          if (ids.length === 0) return;
          try {
            await apiClient.patch(await leadsPath('/bulk/status'), { ids, status: status.toUpperCase() });
            await get().fetchAll();
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to update the leads') });
          }
        },

        bulkDelete: async () => {
          const ids = get().selectedIds;
          if (ids.length === 0) return;
          try {
            await apiClient.post(await leadsPath('/bulk/delete'), { ids });
            await get().fetchAll();
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to delete the leads') });
          }
        },

        deleteLead: async (id) => {
          try {
            await apiClient.delete(await leadsPath(`/${id}`));
            set((s) => ({ error: null, leads: s.leads.filter((l) => l.id !== id), selectedIds: s.selectedIds.filter((x) => x !== id) }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to delete the lead') });
          }
        },

        convertToContact: async (id) => {
          try {
            const res = await apiClient.post<any>(await leadsPath(`/${id}/convert`), {});
            if (!res.success) throw new Error(res.error || 'Failed to convert the lead');
            set((s) => ({ error: null, leads: s.leads.map((l) => (l.id === id ? { ...l, status: 'converted' as LeadStatus } : l)) }));
            return true;
          } catch (err) {
            const message = errorMessage(err, 'Failed to convert the lead');
            await get().fetchAll(); // e.g. someone already converted it: show what the server has
            set({ error: message }); // set after the reload, which clears errors
            return false;
          }
        },
      };
    },
    { name: 'leads-store' }
  )
);
