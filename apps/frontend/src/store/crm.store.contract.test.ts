import { describe, expect, it } from 'vitest';
import { useAuthStore } from './auth.store';
import { useCrmStore } from './crm.store';
import { useLeadsStore } from './leads.store';
import { useTeamStore } from './team.store';

// Runs the real CRM and Leads code against a real running API.
// Skipped in normal test runs; CI starts the API and sets VITE_API_CONTRACT=1.
const password = 'Str0ng!Passw0rd';

async function signUp(label: string) {
  const email = `crm-contract-${label}+${Date.now()}@example.com`;
  useTeamStore.setState({ currentOrganizationId: null, organizations: [], organization: null, members: [] } as never);
  useCrmStore.setState({ companies: [], contacts: [], deals: [], activities: [], loadedOrganizationId: null, error: null } as never);
  useLeadsStore.setState({ leads: [], loadedOrganizationId: null, error: null } as never);
  await useAuthStore.getState().register({ email, name: `Crm ${label}`, password, confirmPassword: password, acceptTerms: true } as never);
  expect(useAuthStore.getState().isAuthenticated).toBe(true);
}

describe.skipIf(!import.meta.env.VITE_API_CONTRACT)('CRM and Leads stores against the live API', () => {
  it('works end to end for one organization and shows nothing to another', async () => {
    await signUp('owner');
    const crm = () => useCrmStore.getState();
    const leads = () => useLeadsStore.getState();

    // A new account starts with an empty CRM: no demo data.
    await crm().fetchAll();
    expect(crm().error).toBeNull();
    expect(crm().contacts).toHaveLength(0);
    expect(crm().deals).toHaveLength(0);
    expect(crm().loadedOrganizationId).toBeTruthy();

    const ann = await crm().addContact({ name: 'Ann Alvarez', email: 'Ann@Acme.com', companyName: 'Acme Corp' });
    expect(ann?.email).toBe('ann@acme.com');
    expect(crm().companies.map((c) => c.name)).toEqual(['Acme Corp']);
    // Same company typed in another case is reused, not duplicated.
    const bea = await crm().addContact({ name: 'Bea Brown', email: 'bea@acme.com', companyName: 'ACME CORP' });
    expect(bea?.companyId).toBe(ann?.companyId);
    expect(crm().companies).toHaveLength(1);

    expect(await crm().addContact({ name: 'Bad', email: 'not-an-email' })).toBeNull();
    expect(crm().error).toBeTruthy();

    const deal = await crm().addDeal({ title: 'Annual contract', contactId: ann!.id, valueCents: 250000 });
    expect(deal?.value).toBe(250000);
    await crm().moveDeal(deal!.id, 'qualified');
    expect(crm().deals.find((d) => d.id === deal!.id)?.stage).toBe('qualified');

    await crm().addActivity(ann!.id, 'Called, wants a quote');
    await crm().loadActivities(ann!.id);
    const timeline = crm().getActivitiesForContact(ann!.id);
    expect(timeline.map((a) => a.type).sort()).toEqual(['note', 'stage_change']);
    expect(timeline.find((a) => a.type === 'note')?.authorName).toBe('Crm owner');

    // Leads: add, convert (creates the contact), cannot convert twice.
    const lead = await leads().addLead({ name: 'Lee Lead', email: 'lee@globex.io', company: 'ACME corp', source: 'referral' });
    expect(lead?.status).toBe('new');
    expect(await leads().convertToContact(lead!.id)).toBe(true);
    expect(leads().leads.find((l) => l.id === lead!.id)?.status).toBe('converted');
    expect(await leads().convertToContact(lead!.id)).toBe(false);
    expect(leads().error).toMatch(/already been converted/);

    await crm().fetchAll();
    expect(crm().contacts.map((c) => c.email)).toContain('lee@globex.io');
    expect(crm().companies).toHaveLength(1); // the converted lead joined the existing company
    const lee = crm().contacts.find((c) => c.email === 'lee@globex.io');
    expect(lee?.companyId).toBe(ann?.companyId);

    const owned = crm().contacts.length;
    expect(owned).toBe(3);

    // A different account has its own organization and sees none of it.
    useAuthStore.setState({ user: null, isAuthenticated: false } as never);
    localStorage.clear();
    await signUp('stranger');
    await crm().fetchAll();
    await leads().fetchAll();
    expect(crm().contacts).toHaveLength(0);
    expect(crm().deals).toHaveLength(0);
    expect(crm().companies).toHaveLength(0);
    expect(leads().leads).toHaveLength(0);
    expect(crm().error).toBeNull();
  }, 60000);
});
