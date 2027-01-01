import { useEffect } from 'react';
import { create } from 'zustand';
import { apiClient } from '../api/client';
import { useAuthStore } from './auth.store';
import { useTeamStore } from './team.store';

// The plan of the workspace on screen, as its subscription says. The account's own planId is not it.
interface PlanState {
  organizationId: string | null;
  plan: string | null;
  set: (organizationId: string, plan: string) => void;
  reset: () => void;
}

export const usePlanStore = create<PlanState>((set) => ({
  organizationId: null,
  plan: null,
  set: (organizationId, plan) => set({ organizationId, plan }),
  reset: () => set({ organizationId: null, plan: null }),
}));

/** null while not yet known. */
export function useWorkspacePlan(): string | null {
  const current = useTeamStore((s) => s.currentOrganizationId);
  const { organizationId, plan } = usePlanStore();
  // The layout is also drawn around signed-out pages, which must not ask for anything.
  const signedIn = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    if (!signedIn) return undefined;
    let live = true;
    void (async () => {
      try {
        const id = current ?? (await useTeamStore.getState().ensureOrganization());
        if (!id || !live) return;
        const res = await apiClient.get<{ plan: string }>(`/api/organizations/${id}/billing`);
        // An answer for a workspace or session that has since changed is dropped.
        if (live && res.data && useTeamStore.getState().currentOrganizationId === id) usePlanStore.getState().set(id, res.data.plan);
      } catch {
        // The badge is informational: without an answer nothing is claimed.
      }
    })();
    return () => {
      live = false;
    };
  }, [current, signedIn]);

  return signedIn && organizationId && organizationId === current ? plan : null;
}
