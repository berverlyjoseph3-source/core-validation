import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { apiClient } from '../api/client';
import { useTeamStore } from './team.store';
import type { Appointment, AppointmentStatus } from '../types/appointments.types';

// The API client rejects with a plain { message, code, status } object rather than an Error.
const errorMessage = (err: unknown, fallback: string): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
};

const toAppointment = (a: any): Appointment => ({
  id: a.id,
  title: a.title,
  description: a.description ?? undefined,
  contactId: a.contactId ?? undefined,
  contactName: a.contactName ?? undefined,
  contactEmail: a.contactEmail ?? undefined,
  location: a.location ?? undefined,
  status: a.status.toLowerCase() as AppointmentStatus,
  startTime: new Date(a.startTime),
  endTime: new Date(a.endTime),
  createdAt: new Date(a.createdAt),
});

export interface NewAppointment {
  title: string;
  contactName?: string;
  contactEmail?: string;
  location?: string;
  startTime: Date;
  endTime: Date;
}

/** saved: stored and on screen. stale: stored, but the person has moved on. busy: already running. */
export type SaveResult = 'saved' | 'stale' | 'failed' | 'busy';

const initialData = () => ({
  appointments: [] as Appointment[],
  isLoading: false,
  error: null as string | null,
  busy: {} as Record<string, boolean | undefined>,
  loadedOrganizationId: null as string | null,
});

type AppointmentsState = ReturnType<typeof initialData> & {
  reset: () => void;
  fetchAll: () => Promise<void>;
  createAppointment: (input: NewAppointment) => Promise<SaveResult>;
  updateStatus: (id: string, status: AppointmentStatus) => Promise<SaveResult>;
  deleteAppointment: (id: string) => Promise<SaveResult>;
};

// `epoch` changes with the workspace or the signed-in person: answers from before are stale.
let epoch = 0;
let fetchGeneration = 0;
// Counts completed changes, so that a list read before a change never overwrites it.
let changes = 0;

export const useAppointmentsStore = create<AppointmentsState>()(
  devtools(
    (set, get) => {
      // Nothing is shown as changed until the server has saved it.
      const change = async (
        key: string,
        fallback: string,
        send: (base: string) => Promise<{ success: boolean; data?: unknown; error?: string }>,
        apply: (list: Appointment[], data: unknown) => Appointment[],
      ): Promise<SaveResult> => {
        if (get().busy[key]) return 'busy';
        const organizationId = get().loadedOrganizationId;
        if (!organizationId || useTeamStore.getState().currentOrganizationId !== organizationId) {
          set({ error: 'The workspace is still loading or has changed. Try again.' });
          return 'failed';
        }
        const startedIn = epoch;
        set((s) => ({ error: null, busy: { ...s.busy, [key]: true } }));
        try {
          const res = await send(`/api/organizations/${organizationId}/appointments`);
          if (!res.success) throw new Error(res.error || fallback);
          if (startedIn !== epoch) return 'stale';
          changes += 1;
          set((s) => ({
            busy: { ...s.busy, [key]: false },
            appointments: apply(s.appointments, res.data).sort((a, b) => a.startTime.getTime() - b.startTime.getTime()),
          }));
          return 'saved';
        } catch (err) {
          if (startedIn === epoch) set((s) => ({ busy: { ...s.busy, [key]: false }, error: errorMessage(err, fallback) }));
          return 'failed';
        }
      };
      let recovering = false;

      return {
        ...initialData(),

        reset: () => {
          epoch += 1;
          set(initialData());
        },

        fetchAll: async () => {
          const mine = ++fetchGeneration;
          let requested: string | null = null;
          set({ isLoading: true, error: null });
          try {
            const organizationId = await useTeamStore.getState().ensureOrganization();
            if (mine !== fetchGeneration) return;
            if (!organizationId) throw new Error('No workspace is available');
            requested = organizationId;
            if (organizationId !== get().loadedOrganizationId) set({ appointments: [], loadedOrganizationId: organizationId });
            const startedIn = epoch;
            let res;
            let before;
            do {
              before = changes;
              res = await apiClient.get<any[]>(`/api/organizations/${organizationId}/appointments`);
              if (mine !== fetchGeneration || startedIn !== epoch) return;
            } while (before !== changes);
            if (!res.success || !res.data) throw new Error(res.error || 'Failed to load appointments');
            set({ appointments: res.data.map(toAppointment), isLoading: false });
          } catch (err) {
            if (mine !== fetchGeneration) return;
            if (requested && useTeamStore.getState().currentOrganizationId !== requested) return;
            // 404: removed from the selected workspace. Reload the workspaces and try again, once.
            if ((err as { status?: number })?.status === 404 && requested && !recovering) {
              recovering = true;
              try {
                await useTeamStore.getState().refreshOrganizations();
                if (useTeamStore.getState().currentOrganizationId !== requested) {
                  recovering = false;
                  await get().fetchAll();
                  return;
                }
              } finally {
                recovering = false;
              }
            }
            set({ isLoading: false, error: errorMessage(err, 'Failed to load appointments') });
          }
        },

        createAppointment: (input) =>
          change(
            'new',
            'Failed to schedule the appointment',
            (base) =>
              apiClient.post(base, { ...input, startTime: input.startTime.toISOString(), endTime: input.endTime.toISOString() }),
            (list, data) => [...list, toAppointment(data)],
          ),

        updateStatus: (id, status) =>
          change(
            id,
            'Failed to update the appointment',
            (base) => apiClient.patch(`${base}/${id}`, { status: status.toUpperCase() }),
            (list, data) => list.map((a) => (a.id === id ? toAppointment(data) : a)),
          ),

        deleteAppointment: (id) =>
          change(
            id,
            'Failed to delete the appointment',
            (base) => apiClient.delete(`${base}/${id}`),
            (list) => list.filter((a) => a.id !== id),
          ),
      };
    },
    { name: 'appointments-store' },
  ),
);

// Switching workspace empties the screen at once and makes every request in flight stale.
useTeamStore.subscribe((state, previous) => {
  const before = previous.currentOrganizationId;
  if (before && state.currentOrganizationId !== before) useAppointmentsStore.getState().reset();
});
