import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../api/client', () => ({ apiClient: api }));

import { useBillingStore } from './billing.store';
import { usePlanStore } from './plan.store';
import { resetOrganizationScopedStores } from './session-reset';
import { useTeamStore } from './team.store';

const store = () => useBillingStore.getState();
const input = { provider: 'FLUTTERWAVE', plan: 'STARTER', interval: 'MONTH', currency: 'USD' } as const;
const switchTo = (id: string) => useTeamStore.setState({ currentOrganizationId: id, ensureOrganization: async () => id } as never);

beforeEach(async () => {
  vi.resetAllMocks();
  resetOrganizationScopedStores();
  switchTo('org-1');
  api.get.mockResolvedValue({ success: true, data: { plan: 'FREE' } });
  await store().load();
});

describe('Billing store', () => {
  it('starts one checkout however often it is pressed, and sends no amount', async () => {
    api.post.mockResolvedValue({ success: true, data: { url: 'https://pay.example/x' } });
    const [first, second] = await Promise.all([store().checkout(input), store().checkout(input)]);
    expect([first, second]).toEqual(['https://pay.example/x', null]);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/api/organizations/org-1/billing/checkout', input);
  });

  it.each(['javascript:alert(1)', 'http://pay.example/x', 'not a url'])('refuses to go to %s', async (url) => {
    api.post.mockResolvedValue({ success: true, data: { url } });
    expect(await store().checkout(input)).toBeNull();
    expect(store().isPaying).toBe(false);
    expect(store().error).toBeTruthy();
  });

  it('does not redirect if the workspace changed while waiting', async () => {
    api.post.mockImplementation(async () => {
      switchTo('org-2');
      return { success: true, data: { url: 'https://pay.example/x' } };
    });
    expect(await store().checkout(input)).toBeNull();
    expect(store().overview).toBeNull();
  });
});

describe('Workspace plan', () => {
  it('follows the subscription loaded for the workspace and is forgotten on sign-out', async () => {
    api.get.mockResolvedValue({ success: true, data: { plan: 'PROFESSIONAL' } });
    await store().load();
    expect(usePlanStore.getState()).toMatchObject({ organizationId: 'org-1', plan: 'PROFESSIONAL' });
    resetOrganizationScopedStores();
    expect(usePlanStore.getState().plan).toBeNull();
  });
});
