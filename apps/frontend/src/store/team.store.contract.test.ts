import { describe, expect, it } from 'vitest';
import { useAuthStore } from './auth.store';
import { useTeamStore } from './team.store';

// Runs the real Team code against a real running API.
// Skipped in normal test runs; CI starts the API and sets VITE_API_CONTRACT=1.
describe.skipIf(!import.meta.env.VITE_API_CONTRACT)('team store against the live API', () => {
  it('loads the workspace, invites, changes a role, removes a member, and handles unverified accounts', async () => {
    const password = 'Str0ng!Passw0rd';
    const email = `team-contract+${Date.now()}@example.com`;
    await useAuthStore.getState().register({ email, name: 'Team Contract', password, confirmPassword: password, acceptTerms: true } as never);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    const team = () => useTeamStore.getState();
    await team().fetchWorkspace();
    expect(team().error).toBeNull();
    expect(team().organization?.name).toContain('Team Contract');
    expect(team().myRole).toBe('owner');
    expect(team().organizations).toHaveLength(1);
    expect(team().members).toHaveLength(1);

    const invitee = `invitee+${Date.now()}@example.com`;
    const link = await team().inviteMember(invitee, 'member');
    expect(link).toContain('/invitations/accept?token=');
    const invited = team().members.find((m) => m.email === invitee);
    expect(invited?.status).toBe('invited');

    await team().updateRole(invited!.id, 'admin');
    expect(team().members.find((m) => m.id === invited!.id)?.role).toBe('admin');

    // A rejected invite must come back as the server's message and null, not a crash.
    expect(await team().inviteMember(email, 'member')).toBeNull();
    expect(team().error).toMatch(/already a member/i);

    await team().removeMember(invited!.id);
    expect(team().members.find((m) => m.id === invited!.id)).toBeUndefined();

    // This new account has not verified its email, so invitations are held back.
    await team().fetchInvitations();
    expect(team().emailVerificationRequired).toBe(true);
    expect(await team().lookupInvitation('x'.repeat(43))).toBeNull();
    expect(team().emailVerificationRequired).toBe(true);

    await team().fetchWorkspace();
    expect(team().members).toHaveLength(1);
  }, 30000);
});
