import { expect, test } from '@playwright/test';
import { apiDist, createVerifiedUser, signIn, signOut } from './support';

test('the dashboard shows this workspace only, links onward and can sign out', async ({ page }) => {
  const omar = await createVerifiedUser('omar');
  await signIn(page, omar);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome');
  await expect(page.getByText('Nothing booked.')).toBeVisible();

  const { prisma } = apiDist('db/client.js');
  const { organizationId } = await prisma.membership.findFirstOrThrow({ where: { userId: omar.id } });
  const start = new Date(Date.now() + 86_400_000);
  await prisma.appointment.create({ data: { organizationId, userId: omar.id, title: 'Dashboard meeting', startTime: start, endTime: new Date(start.getTime() + 3600_000) } });
  await page.reload();
  await expect(page.getByText('Dashboard meeting')).toBeVisible();
  await expect(page.getByTestId('stat-Upcoming appointments')).toHaveText('1');

  await page.getByRole('link', { name: 'Book an appointment' }).click();
  await expect(page).toHaveURL(/\/appointments/);

  await signOut(page);
  const pia = await createVerifiedUser('pia');
  await signIn(page, pia);
  await expect(page.getByText('Nothing booked.')).toBeVisible();
  await expect(page.getByText('Dashboard meeting')).toHaveCount(0);
});
