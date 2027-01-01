import { useAuthStore } from './auth.store';
import { useCrmStore } from './crm.store';
import { useLeadsStore } from './leads.store';
import { useMessagesStore } from './messages.store';
import { useAppointmentsStore } from './appointments.store';
import { useBillingStore } from './billing.store';
import { usePlanStore } from './plan.store';
import { useTeamStore } from './team.store';

// Workspace data (team, CRM, leads, messages, appointments, billing) belongs to the person who is signed in. Whenever the signed-in
// person changes (sign out, sign in as someone else, session expiry) it is wiped, so one person never
// sees, or sends requests for, what the previous person had open in the same browser tab.
export function resetOrganizationScopedStores(): void {
  useTeamStore.getState().reset();
  useCrmStore.getState().reset();
  useLeadsStore.getState().reset();
  useMessagesStore.getState().reset();
  useAppointmentsStore.getState().reset();
  useBillingStore.getState().reset();
  usePlanStore.getState().reset();
}

let signedInUserId: string | null = useAuthStore.getState().user?.id ?? null;

useAuthStore.subscribe((state) => {
  const userId = state.user?.id ?? null;
  if (userId !== signedInUserId) {
    signedInUserId = userId;
    resetOrganizationScopedStores();
  }
});
