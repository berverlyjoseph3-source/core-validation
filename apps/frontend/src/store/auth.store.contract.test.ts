import { describe, expect, it } from 'vitest';
import { useAuthStore } from './auth.store';

// Runs the real login code against a real running API.
// Skipped in normal test runs; CI starts the API and sets VITE_API_CONTRACT=1.
describe.skipIf(!import.meta.env.VITE_API_CONTRACT)('auth store against the live API', () => {
  it('registers, signs out, signs in, restores the user and rejects a wrong password', async () => {
    const email = `contract+${Date.now()}@example.com`;
    const password = 'Str0ng!Passw0rd';
    const store = () => useAuthStore.getState();

    await store().register({ email, name: 'Contract Test', password, confirmPassword: password, acceptTerms: true } as never);
    expect(store().isAuthenticated).toBe(true);

    await store().logout();
    expect(store().isAuthenticated).toBe(false);

    await store().login({ email, password } as never);
    expect(store().isAuthenticated).toBe(true);
    expect(store().user?.planId).toBe('FREE');

    // Simulates a page reload: the user must come back with a name, not blank.
    useAuthStore.setState({ user: null });
    await store().loadUser();
    expect(store().user?.email).toBe(email);
    expect(store().user?.name).toBe('Contract Test');

    await store().logout();
    await store().login({ email, password: 'Wrong!Passw0rd1' } as never);
    expect(store().isAuthenticated).toBe(false);
    expect(store().error).toBeTruthy();
  }, 30000);
});
