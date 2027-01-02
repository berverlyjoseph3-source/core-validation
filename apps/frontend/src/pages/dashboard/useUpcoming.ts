import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { useTeamStore } from '../../store/team.store';

export interface Upcoming {
  id: string;
  title: string;
  contactName?: string | null;
  startTime: string;
  status: string;
}

/** The next five appointments of the workspace on screen; null while loading. */
export function useUpcoming() {
  const organizationId = useTeamStore((s) => s.currentOrganizationId);
  const [state, setState] = useState<{ id: string | null; items: Upcoming[] | null; failed: boolean }>({ id: null, items: null, failed: false });

  useEffect(() => {
    let live = true;
    void (async () => {
      const id = organizationId ?? (await useTeamStore.getState().ensureOrganization().catch(() => null));
      if (!id || !live) return;
      try {
        const res = await apiClient.get<Upcoming[]>(`/api/organizations/${id}/appointments?from=${encodeURIComponent(new Date().toISOString())}`);
        if (!res.success || !res.data) throw new Error(res.error);
        const items = res.data.filter((a) => a.status === 'SCHEDULED' || a.status === 'CONFIRMED').slice(0, 5);
        if (live) setState({ id, items, failed: false });
      } catch {
        if (live) setState({ id, items: null, failed: true });
      }
    })();
    return () => {
      live = false;
    };
  }, [organizationId]);

  // What was loaded for another workspace is never shown.
  const fresh = state.id === organizationId;
  return { items: fresh ? state.items : null, failed: fresh && state.failed };
}
