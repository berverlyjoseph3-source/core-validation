import { expect, test } from '@playwright/test';
import { API, createUser, isVerified, newVerificationToken } from './support';

test.describe('email verification in a real browser', () => {
  test('a new person registers through the form and lands on their account', async ({ page }) => {
    const email = `e2e-register-${Date.now()}@example.com`;
    await page.goto('/register');
    await page.locator('#name').fill('Browser Person');
    await page.locator('#email').fill(email);
    await page.locator('#password').fill('Str0ng!Passw0rd');
    await page.locator('#confirmPassword').fill('Str0ng!Passw0rd');
    await page.locator('input[name="acceptTerms"]').check();
    await page.locator('form').getByRole('button', { name: /create account|sign up|register/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(email)).toBeVisible();
  });

  test('opening the emailed link verifies nothing; only the button does, and only once', async ({ page, request }) => {
    const user = await createUser('verify');
    const token = await newVerificationToken(user);
    expect(await isVerified(user)).toBe(false);

    // What a mail scanner does: fetch the link from the email without a browser. It must be harmless.
    const scan = await request.get(`${API}/api/auth/verify-email?token=${token}`, { maxRedirects: 0 });
    expect(scan.status()).toBe(302);
    expect(scan.headers()['location']).toContain('/verify-email?token=');
    expect(await isVerified(user)).toBe(false);

    // What the person does: open the page, see the button, press it.
    await page.goto(`/verify-email?token=${token}`);
    await expect(page.getByRole('button', { name: 'Confirm my email' })).toBeVisible();
    expect(await isVerified(user)).toBe(false); // still nothing happened by merely looking
    await page.getByRole('button', { name: 'Confirm my email' }).click();
    await expect(page.getByRole('status')).toContainText('verified');
    expect(await isVerified(user)).toBe(true);

    // The same link a second time is refused with a clear message.
    await page.goto(`/verify-email?token=${token}`);
    await page.getByRole('button', { name: 'Confirm my email' }).click();
    await expect(page.getByRole('alert')).toContainText(/Invalid or expired/);
  });

  test('a link with no token explains the problem instead of failing silently', async ({ page }) => {
    await page.goto('/verify-email');
    await expect(page.getByRole('alert')).toContainText('incomplete');
    await expect(page.getByRole('button', { name: 'Confirm my email' })).toHaveCount(0);
  });
});
