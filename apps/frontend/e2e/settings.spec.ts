import { expect, test } from '@playwright/test';
import { API, apiDist, createVerifiedUser, goTo, signIn } from './support';

test('changing the password really changes it and ends other sessions, keeping this one', async ({ page, request }) => {
  const kate = await createVerifiedUser('kate');
  const next = 'N3w!Passw0rd-kate';
  await signIn(page, kate);
  await goTo(page, 'Settings');

  await page.getByLabel('Name').fill('Kate Renamed');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('status')).toContainText('Name saved');

  await page.getByLabel('Current password').fill('Wrong!Passw0rd1');
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByLabel('Confirm new password').fill(next);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert')).toContainText('current password is not correct');
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue(next);

  await page.getByLabel('Current password').fill(kate.password);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Password changed' })).toBeVisible();

  // Still signed in here, after a reload too; the older session and old password are refused.
  await page.reload();
  await expect(page.getByLabel('Name')).toHaveValue('Kate Renamed');
  expect((await request.get(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${kate.token}` } })).status()).toBe(401);
  const login = (password: string) => request.post(`${API}/api/auth/login`, { data: { email: kate.email, password } });
  expect((await login(kate.password)).ok()).toBe(false);
  expect((await login(next)).ok()).toBe(true);
});

test('an emailed reset link sets a new password', async ({ page, request }) => {
  const liam = await createVerifiedUser('liam');
  const next = 'R3set!Passw0rd-liam';
  // Stands in for reading the email: stores a token the way the API does (only its hash).
  const clear = `e2e-reset-${Date.now()}`;
  const { PasswordResetService } = apiDist('auth/services/password-reset.service.js');
  const { prisma } = apiDist('db/client.js');
  await prisma.passwordResetToken.create({
    data: { userId: liam.id, token: PasswordResetService.hashToken(clear), expiresAt: new Date(Date.now() + 3600_000) },
  });

  await page.goto(`/reset-password?token=${clear}`);
  const fields = page.locator('input[type="password"]');
  await fields.nth(0).fill(next);
  await fields.nth(1).fill(next);
  await page.locator('button[type="submit"]').click();
  await expect
    .poll(async () => (await request.post(`${API}/api/auth/login`, { data: { email: liam.email, password: next } })).status())
    .toBe(200);
});
