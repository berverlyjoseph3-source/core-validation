import { expect, test } from '@playwright/test';

test('the landing page loads without crashing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('signed-out pages ask for nothing that needs a sign-in', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/(team|organizations|auth\/logout)/.test(request.url())) calls.push(request.url());
  });
  await page.goto('/login');
  await page.waitForTimeout(2000);
  expect(calls).toEqual([]);
});
