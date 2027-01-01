import { expect, test } from '@playwright/test';
import { apiDist, createVerifiedUser, goTo, signIn } from './support';

test('reports and analytics show the workspace’s own figures and download', async ({ page }) => {
  const nia = await createVerifiedUser('nia');
  const { prisma } = apiDist('db/client.js');
  await signIn(page, nia);
  await goTo(page, 'Reports');
  await expect(page.getByTestId('stat-Team members')).toHaveText('1');
  // The personal workspace is created on first use, so it is looked up after the visit.
  const membership = await prisma.membership.findFirstOrThrow({ where: { userId: nia.id } });
  await prisma.lead.create({ data: { organizationId: membership.organizationId, userId: nia.id, name: 'Lead', email: 'lead@example.com' } });

  await page.reload();
  await expect(page.getByText('Leads by status')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^report-.*\.csv$/);

  await page.goto('/analytics');
  await expect(page.getByTestId('stat-New leads')).toHaveText('1');
  await page.getByLabel('Period').selectOption('7');
  await expect(page.getByText('in the 7 days before').first()).toBeVisible();
});
