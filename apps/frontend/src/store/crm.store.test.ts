import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../api/client', () => ({ apiClient: api }));

import { useCrmStore } from './crm.store';
import { useTeamStore } from './team.store';

const contactRow = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Ann', email: 'ann@x.co', status: 'LEAD', tags: [], avatarColor: '#fff', createdAt: '2026-01-01T00:00:00Z', ...over,
});
const dealRow = (over: Record<string, unknown> = {}) => ({
  id: 'd1', title: 'Deal', contactId: 'c1', stage: 'LEAD', valueCents: 1000, currency: 'USD', probability: 0,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  useTeamStore.setState({ currentOrganizationId: 'org-1', ensureOrganization: async () => 'org-1' } as never);
  useCrmStore.setState({
    companies: [], contacts: [], deals: [], activities: [], filters: { searchQuery: '' },
    selectedContactId: null, isLoading: false, error: null, loadedOrganizationId: null,
  });
});

describe('CRM store', () => {
  it('starts empty: there is no built-in demo data', () => {
    const s = useCrmStore.getState();
    expect(s.contacts).toEqual([]);
    expect(s.deals).toEqual([]);
    expect(s.companies).toEqual([]);
    expect(s.activities).toEqual([]);
  });

  it('loads from the CRM of the selected organization', async () => {
    api.get.mockResolvedValue({ success: true, data: { contacts: [contactRow()], deals: [dealRow()], companies: [] } });
    await useCrmStore.getState().fetchAll();
    expect(api.get).toHaveBeenCalledWith('/api/organizations/org-1/crm/overview');
    expect(useCrmStore.getState().contacts.map((c) => c.name)).toEqual(['Ann']);
    expect(useCrmStore.getState().deals[0].stage).toBe('lead');
  });

  it('shows an error and NO fake data when the API fails', async () => {
    api.get.mockRejectedValue({ message: 'Network down', status: 0 });
    await useCrmStore.getState().fetchAll();
    const s = useCrmStore.getState();
    expect(s.error).toBe('Network down');
    expect(s.contacts).toEqual([]);
    expect(s.isLoading).toBe(false);
  });

  it('drops the previous organization data when the workspace changes', async () => {
    api.get.mockResolvedValue({ success: true, data: { contacts: [contactRow()], deals: [], companies: [] } });
    await useCrmStore.getState().fetchAll();
    useTeamStore.setState({ currentOrganizationId: 'org-2', ensureOrganization: async () => 'org-2' } as never);
    api.get.mockResolvedValue({ success: true, data: { contacts: [], deals: [], companies: [] } });
    await useCrmStore.getState().fetchAll();
    expect(api.get).toHaveBeenLastCalledWith('/api/organizations/org-2/crm/overview');
    expect(useCrmStore.getState().contacts).toEqual([]);
  });

  it('creates a company when the typed name is new, then the contact linked to it', async () => {
    api.post
      .mockResolvedValueOnce({ success: true, data: { id: 'co1', name: 'Acme', createdAt: '2026-01-01T00:00:00Z' } })
      .mockResolvedValueOnce({ success: true, data: contactRow({ companyId: 'co1' }) });
    const created = await useCrmStore.getState().addContact({ name: 'Ann', email: 'ann@x.co', companyName: ' Acme ' });
    expect(api.post).toHaveBeenNthCalledWith(1, '/api/organizations/org-1/crm/companies', { name: 'Acme' });
    expect(api.post.mock.calls[1][1]).toMatchObject({ name: 'Ann', email: 'ann@x.co', companyId: 'co1' });
    expect(created?.companyId).toBe('co1');
    expect(useCrmStore.getState().contacts).toHaveLength(1);
  });

  it('reuses an existing company with the same name instead of creating a duplicate', async () => {
    useCrmStore.setState({ companies: [{ id: 'co9', name: 'ACME', createdAt: new Date() }] });
    api.post.mockResolvedValue({ success: true, data: contactRow({ companyId: 'co9' }) });
    await useCrmStore.getState().addContact({ name: 'Ann', email: 'ann@x.co', companyName: 'acme' });
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][0]).toBe('/api/organizations/org-1/crm/contacts');
    expect(api.post.mock.calls[0][1]).toMatchObject({ companyId: 'co9' });
  });

  it('reports a rejected contact with the server reason and does not add it', async () => {
    api.post.mockRejectedValue({ message: 'Validation failed', status: 400 });
    expect(await useCrmStore.getState().addContact({ name: 'Ann', email: 'bad' })).toBeNull();
    expect(useCrmStore.getState().error).toBe('Validation failed');
    expect(useCrmStore.getState().contacts).toEqual([]);
  });

  it('keeps a contact on screen when the server refuses to delete it', async () => {
    useCrmStore.setState({ contacts: [{ id: 'c1', name: 'Ann', email: 'a@x.co', status: 'lead', tags: [], avatarColor: '#fff', createdAt: new Date() }] });
    api.delete.mockRejectedValue({ message: 'You do not have permission to do that in this workspace', status: 403 });
    await useCrmStore.getState().deleteContact('c1');
    expect(useCrmStore.getState().contacts).toHaveLength(1);
    expect(useCrmStore.getState().error).toMatch(/permission/);
  });

  it('removes a deleted contact together with its deals and timeline', async () => {
    useCrmStore.setState({
      contacts: [{ id: 'c1', name: 'Ann', email: 'a@x.co', status: 'lead', tags: [], avatarColor: '#fff', createdAt: new Date() }],
      deals: [{ id: 'd1', title: 'D', contactId: 'c1', stage: 'lead', value: 0, currency: 'USD', probability: 0, createdAt: new Date(), updatedAt: new Date() }],
      activities: [{ id: 'a1', contactId: 'c1', type: 'note', content: 'x', authorName: 'me', createdAt: new Date() }],
    });
    api.delete.mockResolvedValue({ success: true });
    await useCrmStore.getState().deleteContact('c1');
    const s = useCrmStore.getState();
    expect([s.contacts.length, s.deals.length, s.activities.length]).toEqual([0, 0, 0]);
  });

  it('moves a deal only after the server accepted it', async () => {
    useCrmStore.setState({ deals: [{ id: 'd1', title: 'D', contactId: 'c1', stage: 'lead', value: 0, currency: 'USD', probability: 0, createdAt: new Date(), updatedAt: new Date() }] });
    api.patch.mockResolvedValue({ success: true, data: dealRow({ stage: 'QUALIFIED' }) });
    await useCrmStore.getState().moveDeal('d1', 'qualified');
    expect(api.patch).toHaveBeenCalledWith('/api/organizations/org-1/crm/deals/d1/stage', { stage: 'QUALIFIED' });
    expect(useCrmStore.getState().deals[0].stage).toBe('qualified');
  });

  it('reloads what the server has when a move is rejected (someone else changed the deal)', async () => {
    useCrmStore.setState({ deals: [{ id: 'd1', title: 'D', contactId: 'c1', stage: 'lead', value: 0, currency: 'USD', probability: 0, createdAt: new Date(), updatedAt: new Date() }] });
    api.patch.mockRejectedValue({ message: 'Cannot move the deal: it was changed by someone else. Reload and try again', status: 409 });
    api.get.mockResolvedValue({ success: true, data: { contacts: [], deals: [dealRow({ stage: 'WON' })], companies: [] } });
    await useCrmStore.getState().moveDeal('d1', 'qualified');
    expect(useCrmStore.getState().deals[0].stage).toBe('won'); // the server's truth, not the attempted move
    expect(useCrmStore.getState().error).toMatch(/changed by someone else/); // and the user is told why
  });

  it('loads a contact timeline from the contact endpoint when it is opened', async () => {
    api.get.mockResolvedValue({ success: true, data: { ...contactRow(), activities: [{ id: 'a1', contactId: 'c1', type: 'NOTE', content: 'Called', authorName: 'Olivia', createdAt: '2026-01-02T00:00:00Z' }] } });
    await useCrmStore.getState().loadActivities('c1');
    expect(api.get).toHaveBeenCalledWith('/api/organizations/org-1/crm/contacts/c1');
    expect(useCrmStore.getState().getActivitiesForContact('c1').map((a) => a.content)).toEqual(['Called']);
  });

  it('adds a note from the server response', async () => {
    useCrmStore.setState({ contacts: [{ id: 'c1', name: 'Ann', email: 'a@x.co', status: 'lead', tags: [], avatarColor: '#fff', createdAt: new Date() }] });
    api.post.mockResolvedValue({ success: true, data: { id: 'a1', contactId: 'c1', type: 'NOTE', content: 'Hello', authorName: 'Olivia', createdAt: '2026-01-02T00:00:00Z' } });
    await useCrmStore.getState().addActivity('c1', 'Hello');
    expect(api.post).toHaveBeenCalledWith('/api/organizations/org-1/crm/contacts/c1/activities', { content: 'Hello' });
    expect(useCrmStore.getState().getActivitiesForContact('c1')[0].authorName).toBe('Olivia');
  });

  it('does not call the API when no workspace can be determined', async () => {
    useTeamStore.setState({ currentOrganizationId: null, ensureOrganization: async () => null } as never);
    await useCrmStore.getState().fetchAll();
    expect(api.get).not.toHaveBeenCalled();
    expect(useCrmStore.getState().error).toMatch(/workspace/i);
  });
});
