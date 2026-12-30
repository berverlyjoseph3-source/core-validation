import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../api/client', () => ({ apiClient: api }));

import './session-reset';
import { useAuthStore } from './auth.store';
import { useCrmStore } from './crm.store';
import { useLeadsStore } from './leads.store';
import { useTeamStore } from './team.store';

const personData = (id: string) => ({ id, email: `${id}@x.co`, name: id, role: 'USER', planId: 'FREE' });
const person = (id: string) => personData(id) as never;
const contactRow = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Ann', email: 'ann@x.co', status: 'LEAD', tags: [], avatarColor: '#fff', createdAt: '2026-01-01T00:00:00Z', ...over,
});
const emptyOverview = { success: true, data: { contacts: [], deals: [], companies: [] } };

function fillStoresAs(userId: string, organizationId: string) {
  useAuthStore.setState({ user: person(userId), isAuthenticated: true });
  useTeamStore.setState({
    organizations: [{ id: organizationId, name: 'WS', slug: 'ws', role: 'owner', isPersonal: true }],
    currentOrganizationId: organizationId,
    organization: { id: organizationId, name: 'WS', slug: 'ws' },
    myRole: 'owner',
  } as never);
  useCrmStore.setState({
    contacts: [{ id: 'c1', name: 'Previous person data', email: 'p@x.co', status: 'lead', tags: [], avatarColor: '#fff', createdAt: new Date() }],
    loadedOrganizationId: organizationId,
  } as never);
  useLeadsStore.setState({
    leads: [{ id: 'l1', name: 'Previous lead', email: 'l@x.co', source: 'website', status: 'new', score: 1, conversionProbability: 1, createdAt: new Date() }],
    loadedOrganizationId: organizationId,
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ user: null, isAuthenticated: false });
});

describe('when the signed-in person changes', () => {
  it('wipes the previous person\'s workspace, CRM and leads data', () => {
    fillStoresAs('alice', 'org-alice');
    useAuthStore.setState({ user: null, isAuthenticated: false }); // sign out
    expect(useTeamStore.getState().currentOrganizationId).toBeNull();
    expect(useTeamStore.getState().organizations).toEqual([]);
    expect(useCrmStore.getState().contacts).toEqual([]);
    expect(useCrmStore.getState().loadedOrganizationId).toBeNull();
    expect(useLeadsStore.getState().leads).toEqual([]);
  });

  it('also wipes it when someone else signs in directly, without a sign-out in between', () => {
    fillStoresAs('alice', 'org-alice');
    useAuthStore.setState({ user: person('bob'), isAuthenticated: true });
    expect(useCrmStore.getState().contacts).toEqual([]);
    expect(useLeadsStore.getState().leads).toEqual([]);
    expect(useTeamStore.getState().currentOrganizationId).toBeNull();
  });

  it('leaves the data alone when the same person is merely refreshed', () => {
    fillStoresAs('alice', 'org-alice');
    useAuthStore.setState({ user: { ...personData('alice'), name: 'Alice Renamed' } as never, isAuthenticated: true });
    expect(useCrmStore.getState().contacts).toHaveLength(1);
    expect(useTeamStore.getState().currentOrganizationId).toBe('org-alice');
  });

  it('the next person\'s first request goes to THEIR workspace, never the previous person\'s', async () => {
    fillStoresAs('alice', 'org-alice');
    useAuthStore.setState({ user: person('bob'), isAuthenticated: true });
    api.get.mockImplementation(async (url: string) => {
      if (url === '/api/team/organizations') {
        return { success: true, data: { organizations: [{ id: 'org-bob', name: "Bob's", slug: 'bob', role: 'OWNER', isPersonal: true }] } };
      }
      return emptyOverview;
    });
    await useCrmStore.getState().fetchAll();
    const requested = api.get.mock.calls.map((c) => c[0] as string);
    expect(requested).toContain('/api/organizations/org-bob/crm/overview');
    expect(requested.join(' ')).not.toContain('org-alice');
    expect(useCrmStore.getState().error).toBeNull();
  });

  it('drops an answer that was still on its way for the previous person', async () => {
    fillStoresAs('alice', 'org-alice');
    let finishAlicesRequest!: (value: unknown) => void;
    api.get.mockImplementationOnce(() => new Promise((resolve) => { finishAlicesRequest = resolve; }));
    const pending = useCrmStore.getState().fetchAll();
    await vi.waitFor(() => expect(api.get).toHaveBeenCalled()); // the request is on its way
    useAuthStore.setState({ user: person('bob'), isAuthenticated: true }); // Bob signs in while it loads
    finishAlicesRequest({ success: true, data: { contacts: [contactRow({ name: 'Alice secret contact' })], deals: [], companies: [] } });
    await pending;
    expect(useCrmStore.getState().contacts).toEqual([]);
  });
});

describe('when the workspace changes', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: person('alice'), isAuthenticated: true });
    useTeamStore.setState({
      organizations: [
        { id: 'org-1', name: 'One', slug: 'one', role: 'owner', isPersonal: true },
        { id: 'org-2', name: 'Two', slug: 'two', role: 'admin', isPersonal: false },
      ],
      currentOrganizationId: 'org-1',
    } as never);
  });

  const switchTo = (id: string) => useTeamStore.setState({ currentOrganizationId: id } as never);

  it('shows only the new workspace when an answer for the old one arrives late', async () => {
    let finishOrg1!: (value: unknown) => void;
    api.get.mockImplementationOnce(() => new Promise((resolve) => { finishOrg1 = resolve; }));
    const slow = useCrmStore.getState().fetchAll(); // workspace 1, slow
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    switchTo('org-2');
    api.get.mockResolvedValueOnce({ success: true, data: { contacts: [contactRow({ id: 'c2', name: 'Workspace two contact' })], deals: [], companies: [] } });
    await useCrmStore.getState().fetchAll();
    finishOrg1({ success: true, data: { contacts: [contactRow({ name: 'Workspace one contact' })], deals: [], companies: [] } });
    await slow;
    expect(useCrmStore.getState().contacts.map((c) => c.name)).toEqual(['Workspace two contact']);
  });

  it('sends each request to the workspace that was selected when the action started', async () => {
    api.post.mockResolvedValue({ success: true, data: contactRow() });
    const adding = useCrmStore.getState().addContact({ name: 'Ann', email: 'ann@x.co' });
    switchTo('org-2'); // switched while the action was starting
    await adding;
    const urls = api.post.mock.calls.map((c) => c[0] as string);
    expect(urls.every((u) => u.startsWith('/api/organizations/org-1/'))).toBe(true);
  });

  it('does not put a record created in the old workspace into the list of the new one', async () => {
    let finishCreate!: (value: unknown) => void;
    api.post.mockImplementationOnce(() => new Promise((resolve) => { finishCreate = resolve; }));
    const adding = useCrmStore.getState().addContact({ name: 'Ann', email: 'ann@x.co' });
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    switchTo('org-2');
    finishCreate({ success: true, data: contactRow({ name: 'Created in workspace one' }) });
    const created = await adding;
    expect(created?.name).toBe('Created in workspace one'); // it exists on the server
    expect(useCrmStore.getState().contacts).toEqual([]);    // but is not shown under workspace two
  });

  it('does the same for leads', async () => {
    let finishOrg1!: (value: unknown) => void;
    api.get.mockImplementationOnce(() => new Promise((resolve) => { finishOrg1 = resolve; }));
    const slow = useLeadsStore.getState().fetchAll();
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    switchTo('org-2');
    api.get.mockResolvedValueOnce({ success: true, data: [{ id: 'l2', name: 'Two lead', email: 'two@x.co', source: 'WEBSITE', status: 'NEW', score: 1, conversionProbability: 1, createdAt: '2026-01-01T00:00:00Z' }] });
    await useLeadsStore.getState().fetchAll();
    finishOrg1({ success: true, data: [{ id: 'l1', name: 'One lead', email: 'one@x.co', source: 'WEBSITE', status: 'NEW', score: 1, conversionProbability: 1, createdAt: '2026-01-01T00:00:00Z' }] });
    await slow;
    expect(useLeadsStore.getState().leads.map((l) => l.name)).toEqual(['Two lead']);
  });

  it('team members of a workspace that is no longer selected are not shown', async () => {
    let finishOrg1!: (value: unknown) => void;
    api.get.mockImplementation((url: string) => {
      if (url === '/api/team/organizations') return Promise.resolve({ success: true, data: { organizations: [
        { id: 'org-1', name: 'One', slug: 'one', role: 'OWNER', isPersonal: true },
        { id: 'org-2', name: 'Two', slug: 'two', role: 'ADMIN', isPersonal: false }] } });
      if (url.endsWith('/org-1')) return new Promise((resolve) => { finishOrg1 = resolve; });
      return Promise.resolve({ success: true, data: { organization: { id: 'org-2', name: 'Two', slug: 'two' }, myRole: 'ADMIN', members: [{ id: 'm2', userId: 'u2', role: 'ADMIN', status: 'ACTIVE', invitedAt: '2026-01-01T00:00:00Z', user: { name: 'Two person', email: 't@x.co' } }] } });
    });
    const slow = useTeamStore.getState().fetchWorkspace(); // workspace 1, slow
    await vi.waitFor(() => expect(finishOrg1).toBeTypeOf('function'));
    await useTeamStore.getState().selectOrganization('org-2');
    finishOrg1({ success: true, data: { organization: { id: 'org-1', name: 'One', slug: 'one' }, myRole: 'OWNER', members: [{ id: 'm1', userId: 'u1', role: 'OWNER', status: 'ACTIVE', invitedAt: '2026-01-01T00:00:00Z', user: { name: 'One person', email: 'o@x.co' } }] } });
    await slow;
    expect(useTeamStore.getState().members.map((m) => m.name)).toEqual(['Two person']);
    expect(useTeamStore.getState().organization?.id).toBe('org-2');
  });

  it('never trusts a remembered workspace that is not one of the loaded ones', async () => {
    useTeamStore.setState({ organizations: [], currentOrganizationId: 'org-from-someone-else' } as never);
    api.get.mockResolvedValue({ success: true, data: { organizations: [{ id: 'org-mine', name: 'Mine', slug: 'mine', role: 'OWNER', isPersonal: true }] } });
    expect(await useTeamStore.getState().ensureOrganization()).toBe('org-mine');
  });

  it('falls back to the person\'s own workspace when the selected one is gone, instead of showing an error', async () => {
    api.get.mockImplementation(async (url: string) => {
      if (url === '/api/organizations/org-2/crm/overview') throw { message: 'Organization not found', status: 404 };
      if (url === '/api/team/organizations') {
        return { success: true, data: { organizations: [{ id: 'org-1', name: 'One', slug: 'one', role: 'OWNER', isPersonal: true }] } };
      }
      if (url === '/api/organizations/org-1/crm/overview') {
        return { success: true, data: { contacts: [contactRow({ name: 'My own contact' })], deals: [], companies: [] } };
      }
      throw new Error('unexpected request ' + url);
    });
    switchTo('org-2'); // selected, but the person has just been removed from it
    await useCrmStore.getState().fetchAll();
    expect(useTeamStore.getState().currentOrganizationId).toBe('org-1');
    expect(useCrmStore.getState().contacts.map((c) => c.name)).toEqual(['My own contact']);
    expect(useCrmStore.getState().error).toBeNull();
  });

  it('shows the error when a 404 is not explained by a vanished workspace (no endless retry)', async () => {
    api.get.mockImplementation(async (url: string) => {
      if (url === '/api/team/organizations') {
        return { success: true, data: { organizations: [
          { id: 'org-1', name: 'One', slug: 'one', role: 'OWNER', isPersonal: true },
          { id: 'org-2', name: 'Two', slug: 'two', role: 'ADMIN', isPersonal: false }] } };
      }
      throw { message: 'Organization not found', status: 404 };
    });
    switchTo('org-2');
    await useCrmStore.getState().fetchAll();
    expect(useCrmStore.getState().error).toBe('Organization not found');
    expect(api.get.mock.calls.filter((c) => String(c[0]).endsWith('/crm/overview'))).toHaveLength(1);
  });

  it('does the same for leads', async () => {
    api.get.mockImplementation(async (url: string) => {
      if (url === '/api/organizations/org-2/leads') throw { message: 'Organization not found', status: 404 };
      if (url === '/api/team/organizations') {
        return { success: true, data: { organizations: [{ id: 'org-1', name: 'One', slug: 'one', role: 'OWNER', isPersonal: true }] } };
      }
      return { success: true, data: [] };
    });
    switchTo('org-2');
    await useLeadsStore.getState().fetchAll();
    expect(useTeamStore.getState().currentOrganizationId).toBe('org-1');
    expect(useLeadsStore.getState().error).toBeNull();
  });

  it('two pages hit by the same vanished workspace both recover (no leftover error on the second)', async () => {
    api.get.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/organizations/org-2/')) { await new Promise((r) => setTimeout(r, 5)); throw { message: 'Organization not found', status: 404 }; }
      if (url === '/api/team/organizations') {
        await new Promise((r) => setTimeout(r, 15)); // slow enough that the other page's request is already in flight
        return { success: true, data: { organizations: [{ id: 'org-1', name: 'One', slug: 'one', role: 'OWNER', isPersonal: true }] } };
      }
      if (url === '/api/organizations/org-1/crm/overview') return { success: true, data: { contacts: [contactRow({ name: 'My own contact' })], deals: [], companies: [] } };
      if (url === '/api/organizations/org-1/leads') return { success: true, data: [] };
      throw new Error('unexpected request ' + url);
    });
    switchTo('org-2'); // the person was just removed from it
    await Promise.all([useLeadsStore.getState().fetchAll(), useCrmStore.getState().fetchAll()]);
    expect(useTeamStore.getState().currentOrganizationId).toBe('org-1');
    expect(useCrmStore.getState().error).toBeNull();
    expect(useLeadsStore.getState().error).toBeNull();
    expect(useCrmStore.getState().contacts.map((c) => c.name)).toEqual(['My own contact']);
  });
});
