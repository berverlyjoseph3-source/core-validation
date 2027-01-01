import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { useTeamStore } from '../../store/team.store';

export interface Totals {
  leads: number;
  converted: number;
  contacts: number;
  dealsWon: number;
  appointments: number;
  messages: number;
}
export interface Count {
  label: string;
  count: number;
}
export interface Report {
  days: number;
  current: Totals;
  previous: Totals;
  snapshot: { upcomingAppointments: number; unreadConversations: number; teamMembers: number };
  leadsByStatus: Count[];
  leadsBySource: Count[];
  appointmentsByStatus: Count[];
  conversationsByChannel: Count[];
  pipeline: { stage: string; currency: string; count: number; valueCents: number }[];
  daily: { date: string; leads: number; appointments: number; messages: number }[];
}

/** The report of the workspace on screen. State lives with the page, so nothing outlives it. */
export function useReport(days: number) {
  const organizationId = useTeamStore((s) => s.currentOrganizationId);
  const [state, setState] = useState<{ key: string; report: Report | null; error: string | null }>({ key: '', report: null, error: null });
  const key = `${organizationId}:${days}`;

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const id = organizationId ?? (await useTeamStore.getState().ensureOrganization());
        if (!id || !live) return;
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const res = await apiClient.get<Report>(`/api/organizations/${id}/reports?days=${days}&timeZone=${encodeURIComponent(timeZone)}`);
        if (!res.success || !res.data) throw new Error(res.error || 'Failed to load the report');
        // Answers for an earlier period or workspace are dropped.
        if (live) setState({ key: `${id}:${days}`, report: res.data, error: null });
      } catch (err) {
        const message = (err as { message?: string }).message || 'Failed to load the report';
        if (live) setState({ key, report: null, error: message });
      }
    })();
    return () => {
      live = false;
    };
  }, [organizationId, days, key]);

  const fresh = state.key === key;
  return { report: fresh ? state.report : null, error: fresh ? state.error : null, isLoading: !fresh };
}
