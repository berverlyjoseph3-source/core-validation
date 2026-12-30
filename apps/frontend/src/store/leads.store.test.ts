import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../api/client', () => ({ apiClient: api }));

import { useLeadsStore } from './leads.store';
import { useTeamStore } from './team.store';

const leadRow = (over: Record<string, unknown> = {}) => ({
  id: 'l1', name: 'Lee', email: 'lee@x.co', source: 'WEBSITE', status: 'NEW', score: 50, conversionProbability: 10,
  createdAt: '2026-01-01T00:00:00Z', ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  useTeamStore.setState({ currentOrganizationId: 'org-1', ensureOrganization: async () => 'org-1' } as never);
  useLeadsStore.setState({ leads: [], filters: { searchQuery: '' }, selectedIds: [], isLoading: false, error: null, loadedOrganizationId: null });
});

describe('Leads store', () => {
  it('starts empty and loads from the selected organization', async () => {
    expect(useLeadsStore.getState().leads).toEqual([]);
    api.get.mockResolvedValue({ success: true, data: [leadRow()] });
    await useLeadsStore.getState().fetchAll();
    expect(api.get).toHaveBeenCalledWith('/api/organizations/org-1/leads');
    expect(useLeadsStore.getState().leads[0]).toMatchObject({ name: 'Lee', status: 'new', source: 'website' });
  });

  it('shows an error and no fake leads when the API fails', async () => {
    api.get.mockRejectedValue({ message: 'Network down' });
    await useLeadsStore.getState().fetchAll();
    expect(useLeadsStore.getState().error).toBe('Network down');
    expect(useLeadsStore.getState().leads).toEqual([]);
  });

  it('adds a lead from the server response', async () => {
    api.post.mockResolvedValue({ success: true, data: leadRow({ source: 'REFERRAL' }) });
    const lead = await useLeadsStore.getState().addLead({ name: 'Lee', email: 'lee@x.co', source: 'referral' });
    expect(api.post).toHaveBeenCalledWith('/api/organizations/org-1/leads', expect.objectContaining({ source: 'REFERRAL' }));
    expect(lead?.source).toBe('referral');
    expect(useLeadsStore.getState().leads).toHaveLength(1);
  });

  it('converts through the server and only reports success when it worked', async () => {
    useLeadsStore.setState({ leads: [{ id: 'l1', name: 'Lee', email: 'lee@x.co', source: 'website', status: 'new', score: 1, conversionProbability: 1, createdAt: new Date() }] });
    api.post.mockResolvedValue({ success: true, data: { id: 'c1' } });
    expect(await useLeadsStore.getState().convertToContact('l1')).toBe(true);
    expect(api.post).toHaveBeenCalledWith('/api/organizations/org-1/leads/l1/convert', {});
    expect(useLeadsStore.getState().leads[0].status).toBe('converted');
  });

  it('does NOT fabricate a contact or mark the lead converted when conversion fails', async () => {
    useLeadsStore.setState({ leads: [{ id: 'l1', name: 'Lee', email: 'lee@x.co', source: 'website', status: 'new', score: 1, conversionProbability: 1, createdAt: new Date() }] });
    api.post.mockRejectedValue({ message: 'Cannot convert: this lead has already been converted', status: 409 });
    api.get.mockResolvedValue({ success: true, data: [leadRow({ status: 'CONVERTED' })] });
    expect(await useLeadsStore.getState().convertToContact('l1')).toBe(false);
    expect(useLeadsStore.getState().error).toMatch(/already been converted/);
    expect(useLeadsStore.getState().leads[0].status).toBe('converted'); // refreshed from the server, not guessed
  });

  it('keeps a lead when the server refuses to delete it', async () => {
    useLeadsStore.setState({ leads: [{ id: 'l1', name: 'Lee', email: 'lee@x.co', source: 'website', status: 'new', score: 1, conversionProbability: 1, createdAt: new Date() }] });
    api.delete.mockRejectedValue({ message: 'You do not have permission to do that in this workspace', status: 403 });
    await useLeadsStore.getState().deleteLead('l1');
    expect(useLeadsStore.getState().leads).toHaveLength(1);
    expect(useLeadsStore.getState().error).toMatch(/permission/);
  });

  it('bulk actions send the selected ids and then reload what the server has', async () => {
    useLeadsStore.setState({ selectedIds: ['l1', 'l2'] });
    api.patch.mockResolvedValue({ success: true, data: { updated: 1 } });
    api.get.mockResolvedValue({ success: true, data: [leadRow({ id: 'l1', status: 'QUALIFIED' }), leadRow({ id: 'l2', status: 'CONVERTED' })] });
    await useLeadsStore.getState().bulkSetStatus('qualified');
    expect(api.patch).toHaveBeenCalledWith('/api/organizations/org-1/leads/bulk/status', { ids: ['l1', 'l2'], status: 'QUALIFIED' });
    expect(useLeadsStore.getState().leads.map((l) => l.status)).toEqual(['qualified', 'converted']);
    expect(useLeadsStore.getState().selectedIds).toEqual([]);

    useLeadsStore.setState({ selectedIds: ['l1'] });
    api.post.mockResolvedValue({ success: true, data: { deleted: 1 } });
    api.get.mockResolvedValue({ success: true, data: [leadRow({ id: 'l2' })] });
    await useLeadsStore.getState().bulkDelete();
    expect(api.post).toHaveBeenCalledWith('/api/organizations/org-1/leads/bulk/delete', { ids: ['l1'] });
    expect(useLeadsStore.getState().leads.map((l) => l.id)).toEqual(['l2']);
  });

  it('sends nothing for a bulk action with no selection', async () => {
    await useLeadsStore.getState().bulkSetStatus('contacted');
    await useLeadsStore.getState().bulkDelete();
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });
});
