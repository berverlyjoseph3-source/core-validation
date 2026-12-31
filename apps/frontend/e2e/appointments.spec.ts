import { expect, test } from '@playwright/test';
import { createVerifiedUser, goTo, signIn, signOut } from './support';

test.use({ timezoneId: 'Africa/Kampala' });

test('an appointment keeps its local time, survives a failed save, can be cancelled and deleted, and stays private', async ({ page }) => {
  const hana = await createVerifiedUser('hana');
  const ivan = await createVerifiedUser('ivan');
  const title = `Planning ${Date.now()}`;

  await signIn(page, hana);
  await goTo(page, 'Appointments');
  await expect(page.getByText('No upcoming appointments.')).toBeVisible();
  await page.getByRole('button', { name: 'New Appointment' }).click();
  // The suggested time is the next whole hour on the person's own clock.
  const hour = await page.evaluate(() => (new Date().getHours() + 1) % 24);
  expect(Number((await page.getByLabel('Starts').inputValue()).slice(11, 13))).toBe(hour);
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Starts').fill('2030-05-01T14:00');

  await page.route('**/appointments', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveValue(title);
  await page.unroute('**/appointments');
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByLabel('Title')).toBeHidden();

  await page.reload();
  const card = page.getByTestId('appointment').filter({ hasText: title });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('2:00 PM');
  await card.getByRole('button', { name: 'Cancel appointment' }).click();
  await expect(card).toContainText('cancelled');
  await page.reload();
  await expect(card).toContainText('cancelled');

  await signOut(page);
  await signIn(page, ivan);
  await goTo(page, 'Appointments');
  await expect(page.getByText('No upcoming appointments.')).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await signOut(page);

  await signIn(page, hana);
  await goTo(page, 'Appointments');
  page.once('dialog', (dialog) => dialog.accept());
  await card.getByRole('button', { name: 'Delete' }).click();
  await expect(card).toHaveCount(0);
});
