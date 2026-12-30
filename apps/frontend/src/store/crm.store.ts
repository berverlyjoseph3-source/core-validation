import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { apiClient } from '../api/client';
import { useTeamStore } from './team.store';
import type { Activity, Company, Contact, ContactStatus, CrmFilters, Deal, DealStage } from '../types/crm.types';

// The API client rejects with a plain { message, code, status } object rather than an Error.
const errorMessage = (err: unknown, fallback: string): string => {
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
};

const toCompany = (c: any): Company => ({
  id: c.id,
  name: c.name,
  domain: c.domain ?? undefined,
  industry: c.industry ?? undefined,
  size: c.size ? (c.size.toLowerCase() as Company['size']) : undefined,
  location: c.location ?? undefined,
  createdAt: new Date(c.createdAt),
});

const toContact = (c: any): Contact => ({
  id: c.id,
  name: c.name,
  email: c.email,
  phone: c.phone ?? undefined,
  title: c.title ?? undefined,
  companyId: c.companyId ?? undefined,
  status: c.status.toLowerCase() as ContactStatus,
  tags: c.tags ?? [],
  avatarColor: c.avatarColor,
  lastActivityAt: c.lastActivityAt ? new Date(c.lastActivityAt) : undefined,
  createdAt: new Date(c.createdAt),
});

const toDeal = (d: any): Deal => ({
  id: d.id,
  title: d.title,
  contactId: d.contactId,
  companyId: d.companyId ?? undefined,
  stage: d.stage.toLowerCase() as DealStage,
  value: d.valueCents,
  currency: d.currency,
  probability: d.probability,
  expectedCloseDate: d.expectedCloseDate ? new Date(d.expectedCloseDate) : undefined,
  ownerName: d.ownerName ?? undefined,
  createdAt: new Date(d.createdAt),
  updatedAt: new Date(d.updatedAt),
});

const toActivity = (a: any): Activity => ({
  id: a.id,
  contactId: a.contactId,
  type: a.type.toLowerCase() as Activity['type'],
  content: a.content,
  authorName: a.authorName,
  createdAt: new Date(a.createdAt),
});

export interface NewContact {
  name: string;
  email: string;
  phone?: string;
  title?: string;
  status?: ContactStatus;
  tags?: string[];
  // A company name: an existing company with that name is reused, otherwise it is created.
  companyName?: string;
}

export interface NewDeal {
  title: string;
  contactId: string;
  valueCents?: number;
}

interface CrmState {
  companies: Company[];
  contacts: Contact[];
  deals: Deal[];
  activities: Activity[];
  filters: CrmFilters;
  selectedContactId: string | null;
  isLoading: boolean;
  error: string | null;
  // The organization the data above belongs to, so switching workspaces never shows stale data.
  loadedOrganizationId: string | null;

  // Forgets everything: used when a different person signs in.
  reset: () => void;
  fetchAll: () => Promise<void>;
  setSearchQuery: (query: string) => void;
  setStatusFilter: (status: ContactStatus | undefined) => void;
  selectContact: (id: string | null) => void;
  loadActivities: (contactId: string) => Promise<void>;

  addContact: (contact: NewContact) => Promise<Contact | null>;
  updateContact: (id: string, patch: Partial<Omit<Contact, 'id' | 'createdAt'>>) => Promise<void>;
  deleteContact: (id: string) => Promise<void>;

  addDeal: (deal: NewDeal) => Promise<Deal | null>;
  moveDeal: (dealId: string, stage: DealStage) => Promise<void>;
  addActivity: (contactId: string, content: string) => Promise<void>;

  getCompany: (id?: string) => Company | undefined;
  getContact: (id?: string) => Contact | undefined;
  getDealsForContact: (contactId: string) => Deal[];
  getActivitiesForContact: (contactId: string) => Activity[];
}

const initialCrmState = {
  companies: [] as Company[],
  contacts: [] as Contact[],
  deals: [] as Deal[],
  activities: [] as Activity[],
  filters: { searchQuery: '' } as CrmFilters,
  selectedContactId: null as string | null,
  isLoading: false,
  error: null as string | null,
  loadedOrganizationId: null as string | null,
};

export const useCrmStore = create<CrmState>()(
  devtools(
    (set, get) => {
      // The workspace is resolved ONCE per action and used for both the URL and the "is it still the
      // selected one?" check, so a switch in the middle can never send a request to the wrong place.
      const scope = async () => {
        const id = await useTeamStore.getState().ensureOrganization();
        if (!id) throw new Error('No workspace is available');
        return { id, path: (rest = '') => `/api/organizations/${id}/crm${rest}` };
      };

      // Answers that arrive after the person switched workspace (or user) belong to somewhere else and
      // are dropped instead of being shown under the workspace that is selected now.
      let latestFetch = 0;
      let recovering = false;
      const isCurrent = (organizationId: string | null) => useTeamStore.getState().currentOrganizationId === organizationId;

      return {
        ...initialCrmState,

        reset: () => {
          latestFetch += 1; // anything still in flight is now stale
          set({ ...initialCrmState });
        },

        fetchAll: async () => {
          const myFetch = ++latestFetch;
          let requestedOrganizationId: string | null = null; // the workspace THIS request used
          set({ isLoading: true, error: null });
          try {
            const { id: organizationId, path } = await scope();
            requestedOrganizationId = organizationId;
            if (organizationId !== get().loadedOrganizationId) {
              set({ companies: [], contacts: [], deals: [], activities: [], selectedContactId: null });
            }
            const res = await apiClient.get<{ contacts: any[]; deals: any[]; companies: any[] }>(path('/overview'));
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load CRM data');
            if (myFetch !== latestFetch || !isCurrent(organizationId)) return;
            set({
              companies: res.data.companies.map(toCompany),
              contacts: res.data.contacts.map(toContact),
              deals: res.data.deals.map(toDeal),
              loadedOrganizationId: organizationId,
              isLoading: false,
            });
          } catch (err) {
            if (myFetch !== latestFetch) return;
            // 404 means the selected workspace is gone or the person was removed from it. Reload their
            // workspaces (the selection falls back to their own) and load again, once.
            if ((err as { status?: number })?.status === 404 && requestedOrganizationId && !recovering) {
              recovering = true;
              try {
                await useTeamStore.getState().refreshOrganizations();
                // Compare with the workspace THIS request used, not with a value read just now: another
                // page may already have switched the selection while we were waiting.
                if (useTeamStore.getState().currentOrganizationId !== requestedOrganizationId) {
                  recovering = false;
                  await get().fetchAll();
                  return;
                }
              } finally {
                recovering = false;
              }
            }
            set({ isLoading: false, error: errorMessage(err, 'Failed to load CRM data') });
          }
        },

        setSearchQuery: (query) => set((s) => ({ filters: { ...s.filters, searchQuery: query } })),
        setStatusFilter: (status) => set((s) => ({ filters: { ...s.filters, status } })),
        selectContact: (id) => {
          set({ selectedContactId: id });
          if (id) void get().loadActivities(id);
        },

        // A contact's timeline is only fetched when it is opened.
        loadActivities: async (contactId) => {
          try {
            const { id: organizationId, path } = await scope();
            const res = await apiClient.get<{ activities: any[] }>(path(`/contacts/${contactId}`));
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load the contact');
            if (!isCurrent(organizationId)) return;
            set((s) => ({
              error: null,
              activities: [...s.activities.filter((a) => a.contactId !== contactId), ...res.data!.activities.map(toActivity)],
            }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to load the contact') });
          }
        },

        addContact: async (contact) => {
          try {
            const { id: organizationId, path } = await scope();
            let companyId: string | undefined;
            const wanted = contact.companyName?.trim();
            if (wanted) {
              const existing = get().companies.find((c) => c.name.toLowerCase() === wanted.toLowerCase());
              if (existing) {
                companyId = existing.id;
              } else {
                const created = await apiClient.post<any>(path('/companies'), { name: wanted });
                if (!created.success || !created.data) throw new Error(created.error || 'Failed to create the company');
                const company = toCompany(created.data);
                if (isCurrent(organizationId)) set((s) => ({ companies: [company, ...s.companies] }));
                companyId = company.id;
              }
            }
            const res = await apiClient.post<any>(path('/contacts'), {
              name: contact.name,
              email: contact.email,
              phone: contact.phone || undefined,
              title: contact.title || undefined,
              status: contact.status ? contact.status.toUpperCase() : undefined,
              tags: contact.tags,
              companyId,
            });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to add the contact');
            const created = toContact(res.data);
            if (isCurrent(organizationId)) set((s) => ({ error: null, contacts: [created, ...s.contacts] }));
            return created;
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to add the contact') });
            return null;
          }
        },

        updateContact: async (id, patch) => {
          try {
            const body: Record<string, unknown> = { ...patch };
            if (patch.status) body.status = patch.status.toUpperCase();
            delete body.avatarColor;
            delete body.lastActivityAt;
            const { id: organizationId, path } = await scope();
            const res = await apiClient.patch<any>(path(`/contacts/${id}`), body);
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to update the contact');
            const updated = toContact(res.data);
            if (isCurrent(organizationId)) set((s) => ({ error: null, contacts: s.contacts.map((c) => (c.id === id ? updated : c)) }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to update the contact') });
          }
        },

        deleteContact: async (id) => {
          try {
            const { id: organizationId, path } = await scope();
            await apiClient.delete(path(`/contacts/${id}`));
            if (!isCurrent(organizationId)) return;
            set((s) => ({
              error: null,
              contacts: s.contacts.filter((c) => c.id !== id),
              deals: s.deals.filter((d) => d.contactId !== id),
              activities: s.activities.filter((a) => a.contactId !== id),
              selectedContactId: s.selectedContactId === id ? null : s.selectedContactId,
            }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to delete the contact') });
          }
        },

        addDeal: async (deal) => {
          try {
            const { id: organizationId, path } = await scope();
            const res = await apiClient.post<any>(path('/deals'), {
              title: deal.title,
              contactId: deal.contactId,
              valueCents: deal.valueCents,
            });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to add the deal');
            const created = toDeal(res.data);
            if (isCurrent(organizationId)) set((s) => ({ error: null, deals: [created, ...s.deals] }));
            return created;
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to add the deal') });
            return null;
          }
        },

        // The deal only moves on screen once the server has accepted the move.
        moveDeal: async (dealId, stage) => {
          try {
            const { id: organizationId, path } = await scope();
            const res = await apiClient.patch<any>(path(`/deals/${dealId}/stage`), { stage: stage.toUpperCase() });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to move the deal');
            const moved = toDeal(res.data);
            if (!isCurrent(organizationId)) return;
            set((s) => ({ error: null, deals: s.deals.map((d) => (d.id === dealId ? moved : d)) }));
            // The server records the stage change on the contact's timeline; refresh it if it is open.
            if (get().activities.some((a) => a.contactId === moved.contactId)) await get().loadActivities(moved.contactId);
          } catch (err) {
            const message = errorMessage(err, 'Failed to move the deal');
            await get().fetchAll(); // someone else may have changed it: show what the server has
            set({ error: message }); // set after the reload, which clears errors
          }
        },

        addActivity: async (contactId, content) => {
          try {
            const { id: organizationId, path } = await scope();
            const res = await apiClient.post<any>(path(`/contacts/${contactId}/activities`), { content });
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to add the note');
            const activity = toActivity(res.data);
            if (!isCurrent(organizationId)) return;
            set((s) => ({
              error: null,
              activities: [activity, ...s.activities],
              contacts: s.contacts.map((c) => (c.id === contactId ? { ...c, lastActivityAt: activity.createdAt } : c)),
            }));
          } catch (err) {
            set({ error: errorMessage(err, 'Failed to add the note') });
          }
        },

        getCompany: (id) => (id ? get().companies.find((c) => c.id === id) : undefined),
        getContact: (id) => (id ? get().contacts.find((c) => c.id === id) : undefined),
        getDealsForContact: (contactId) => get().deals.filter((d) => d.contactId === contactId),
        getActivitiesForContact: (contactId) =>
          get()
            .activities.filter((a) => a.contactId === contactId)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      };
    },
    { name: 'crm-store' }
  )
);
