import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../api/client', () => ({ apiClient: api }));

import { useAppointmentsStore } from './appointments.store';
import { resetOrganizationScopedStores } from './session-reset';
import { useTeamStore } from './team.store';

const store = () => useAppointmentsStore.getState();
const row = (id: string, status = 'SCHEDULED') => ({ id, title: id, status, startTime: '2030-01-01T09:00:00Z', endTime: '2030-01-01T10:00:00Z', createdAt: '2026-01-01T00:00:00Z' });
const ok = (data?: unknown) => ({ success: true, data });
const input = { title: 'x', startTime: new Date('2030-01-01T09:00:00Z'), endTime: new Date('2030-01-01T10:00:00Z') };

function deferred() {
  let resolve!: (v: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const switchTo = (id: string) => useTeamStore.setState({ currentOrganizationId: id, ensureOrganization: async () => id } as never);

beforeEach(async () => {
  vi.resetAllMocks();
  resetOrganizationScopedStores();
  switchTo('org-1');
  api.get.mockResolvedValue(ok([row('a')]));
  await store().fetchAll();
});

describe('Appointments store', () => {
  it('shows no sample data when loading fails', async () => {
    resetOrganizationScopedStores();
    switchTo('org-1');
    api.get.mockRejectedValue({ message: 'Network down' });
    await store().fetchAll();
    expect(store().appointments).toEqual([]);
    expect(store().error).toBe('Network down');
  });

  it('changes nothing when create, update or delete fails', async () => {
    api.post.mockRejectedValue({ message: 'no' });
    api.patch.mockRejectedValue({ message: 'no' });
    api.delete.mockRejectedValue({ message: 'no' });
    expect(await store().createAppointment(input)).toBe('failed');
    expect(await store().updateStatus('a', 'cancelled')).toBe('failed');
    expect(await store().deleteAppointment('a')).toBe('failed');
    expect(store().appointments.map((x) => [x.id, x.status])).toEqual([['a', 'scheduled']]);
  });

  it('creates once however often it is pressed', async () => {
    const post = deferred();
    api.post.mockReturnValue(post.promise);
    const first = store().createAppointment(input);
    expect(await store().createAppointment(input)).toBe('busy');
    post.resolve(ok(row('n')));
    expect(await first).toBe('saved');
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('does not let an older list undo a change', async () => {
    const list = deferred();
    api.get.mockReturnValueOnce(list.promise).mockResolvedValue(ok([row('a', 'CANCELLED')]));
    const fetching = store().fetchAll();
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    api.patch.mockResolvedValue(ok(row('a', 'CANCELLED')));
    await store().updateStatus('a', 'cancelled');
    list.resolve(ok([row('a')]));
    await fetching;
    expect(store().appointments[0].status).toBe('cancelled');
  });

  it('after a workspace switch, late success is stale and late failure is silent', async () => {
    for (const settle of ['resolve', 'reject'] as const) {
      switchTo('org-1');
      await store().fetchAll();
      const post = deferred();
      api.post.mockReturnValue(post.promise);
      const saving = store().createAppointment(input);
      switchTo('org-2');
      post[settle](settle === 'resolve' ? ok(row('n')) : { message: 'old' });
      expect(await saving).toBe(settle === 'resolve' ? 'stale' : 'failed');
      expect(store()).toMatchObject({ appointments: [], error: null, busy: {} });
    }
  });

  it('session reset discards a list still on its way', async () => {
    const list = deferred();
    api.get.mockReturnValue(list.promise);
    const fetching = store().fetchAll();
    await Promise.resolve();
    resetOrganizationScopedStores();
    list.resolve(ok([row('private')]));
    await fetching;
    expect(store().appointments).toEqual([]);
  });
});
