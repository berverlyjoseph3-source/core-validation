import { expect, test } from '@playwright/test';
import { createVerifiedUser, goTo, signIn, signOut } from './support';

test('a message is saved, survives a reload, and the next person on the same tab never sees it', async ({ page }) => {
  const erin = await createVerifiedUser('erin');
  const frank = await createVerifiedUser('frank');
  const contact = `Erin Contact ${Date.now()}`;

  await signIn(page, erin);
  await goTo(page, 'Messages');
  await expect(page.getByText('No conversations yet.')).toBeVisible();
  await page.getByRole('button', { name: 'New conversation' }).click();
  await page.getByLabel('Contact name').fill(contact);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByPlaceholder('Type a message…').fill('Hello from Erin');
  await page.getByRole('button', { name: 'Save message' }).click();
  await expect(page.getByText('Hello from Erin')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: new RegExp(contact) }).click();
  await expect(page.getByText('Hello from Erin')).toBeVisible();

  await signOut(page);
  await signIn(page, frank);
  await goTo(page, 'Messages');
  await expect(page.getByText('No conversations yet.')).toBeVisible();
  await expect(page.getByText(contact)).toHaveCount(0);
});

test('drafts stay with their conversation, a failed save keeps the text, and a double Enter saves once', async ({ page }) => {
  const gina = await createVerifiedUser('gina');
  await signIn(page, gina);
  await goTo(page, 'Messages');
  const box = page.getByPlaceholder('Type a message…');
  const open = (name: string) => page.getByRole('button', { name: new RegExp(name) }).click();
  for (const name of ['Alpha', 'Beta']) {
    await page.getByRole('button', { name: 'New conversation' }).click();
    await page.getByLabel('Contact name').fill(name);
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByLabel('Contact name')).toBeHidden();
  }

  // Failed save: the text stays.
  await page.route('**/messages/conversations/*/messages', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await open('Alpha');
  await box.fill('keep me');
  await box.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(box).toHaveValue('keep me');
  await page.unroute('**/messages/conversations/*/messages');

  // Slow save: Enter twice, move to Beta and type there while Alpha is still saving.
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  let posts = 0;
  await page.route('**/messages/conversations/*/messages', async (route) => {
    if (route.request().method() === 'POST') { posts += 1; await held; }
    await route.continue();
  });
  await box.press('Enter');
  await box.press('Enter');
  await open('Beta');
  await expect(box).toHaveValue('');
  await box.fill('beta draft');
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/messages'));
  release();
  await saved;
  await expect(box).toHaveValue('beta draft');
  await open('Alpha');
  await expect(box).toHaveValue('');
  await page.reload();
  await open('Alpha');
  await expect(page.getByText('keep me')).toHaveCount(1);
  expect(posts).toBe(1);
});
