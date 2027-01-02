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

test('the landing page shows the billing prices, no unproven claims, and leads to sign-up', async ({ page }) => {
  await page.goto('/');
  for (const price of ['$39', '$129', '$599']) await expect(page.getByText(price)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/SOC 2|G2|10,000|99\.9/);
  await page.getByRole('link', { name: 'Create a free account' }).click();
  await expect(page).toHaveURL(/\/register/);
});
