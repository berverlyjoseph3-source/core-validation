import { create } from 'zustand';
import { apiClient } from '../api/client';
import { usePlanStore } from './plan.store';
import { useTeamStore } from './team.store';

export interface Payment {
  reference: string;
  provider: 'FLUTTERWAVE' | 'STRIPE';
  plan: string;
  interval: 'MONTH' | 'YEAR';
  amount: number;
  currency: 'USD' | 'UGX';
  status: 'PENDING' | 'PAID' | 'REVIEW' | 'FAILED';
  createdAt: string;
}

export interface Overview {
  plan: string;
  interval: 'MONTH' | 'YEAR' | null;
  periodEnd: string | null;
  canPay: boolean;
  providers: { id: Payment['provider']; currencies: Payment['currency'][] }[];
  plans: { id: string; name: string; prices: Partial<Record<Payment['currency'], Record<'MONTH' | 'YEAR', number>>> }[];
  payments: Payment[];
}

export interface CheckoutInput {
  provider: Payment['provider'];
  plan: string;
  interval: 'MONTH' | 'YEAR';
  currency: Payment['currency'];
}

const errorMessage = (err: unknown, fallback: string): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
};

const initialData = () => ({
  overview: null as Overview | null,
  isLoading: false,
  isPaying: false,
  error: null as string | null,
  loadedOrganizationId: null as string | null,
});

type BillingState = ReturnType<typeof initialData> & {
  reset: () => void;
  load: () => Promise<void>;
  /** The address of the provider's payment page, or null if there is nowhere to go. */
  checkout: (input: CheckoutInput) => Promise<string | null>;
  confirm: (reference: string) => Promise<Payment['status'] | null>;
};

// `epoch` changes with the workspace or the signed-in person: answers from before are stale.
let epoch = 0;
let latestLoad = 0;

export const useBillingStore = create<BillingState>((set, get) => {
  const path = () => {
    const id = get().loadedOrganizationId;
    return id && useTeamStore.getState().currentOrganizationId === id ? `/api/organizations/${id}/billing` : null;
  };

  return {
    ...initialData(),

    reset: () => {
      epoch += 1;
      set(initialData());
    },

    load: async () => {
      const mine = ++latestLoad;
      set({ isLoading: true, error: null });
      try {
        const id = await useTeamStore.getState().ensureOrganization();
        if (mine !== latestLoad) return;
        if (!id) throw new Error('No workspace is available');
        if (id !== get().loadedOrganizationId) set({ overview: null, loadedOrganizationId: id });
        const startedIn = epoch;
        const res = await apiClient.get<Overview>(`/api/organizations/${id}/billing`);
        if (mine !== latestLoad || startedIn !== epoch) return;
        if (!res.success || !res.data) throw new Error(res.error || 'Failed to load billing');
        set({ overview: res.data, isLoading: false });
        usePlanStore.getState().set(id, res.data.plan);
      } catch (err) {
        if (mine === latestLoad) set({ isLoading: false, error: errorMessage(err, 'Failed to load billing') });
      }
    },

    checkout: async (input) => {
      const base = path();
      // One checkout at a time, so a double click cannot start two.
      if (!base || get().isPaying) return null;
      const startedIn = epoch;
      set({ isPaying: true, error: null });
      try {
        const res = await apiClient.post<{ url: string }>(`${base}/checkout`, input);
        if (startedIn !== epoch) return null;
        const url = res.data?.url;
        if (!res.success || !url || new URL(url).protocol !== 'https:') throw new Error(res.error || 'Checkout is not available');
        // isPaying stays on: the browser is about to leave the page.
        return url;
      } catch (err) {
        if (startedIn === epoch) set({ isPaying: false, error: errorMessage(err, 'Failed to start checkout') });
        return null;
      }
    },

    confirm: async (reference) => {
      // Arriving from the provider's page, the workspace may not be loaded yet.
      if (!path()) await get().load();
      const base = path();
      if (!base) return null;
      const startedIn = epoch;
      set({ error: null });
      try {
        const res = await apiClient.post<Payment>(`${base}/payments/${encodeURIComponent(reference)}/confirm`);
        if (startedIn !== epoch || !res.data) return null;
        await get().load();
        return res.data.status;
      } catch (err) {
        if (startedIn === epoch) set({ error: errorMessage(err, 'Could not check the payment') });
        return null;
      }
    },
  };
});

useTeamStore.subscribe((state, previous) => {
  const before = previous.currentOrganizationId;
  if (before && state.currentOrganizationId !== before) useBillingStore.getState().reset();
});
