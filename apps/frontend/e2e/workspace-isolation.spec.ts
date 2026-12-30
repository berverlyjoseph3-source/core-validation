import { expect, test } from '@playwright/test';
import {
  addContactInBrowser,
  addLeadInBrowser,
  addToOrganization,
  createContactViaApi,
  createVerifiedUser,
  goTo,
  personalOrganization,
  removeMember,
  signIn,
  signOut,
  startWatching,
  wasEverShown,
} from './support';

test.describe('one person never sees another person\'s or workspace\'s data', () => {
  test('after signing out and in as someone else, nothing from the previous person is shown (no page reloads)', async ({ page }) => {
    const alice = await createVerifiedUser('alice');
    const bob = await createVerifiedUser('bob');
    const aliceContact = `Alice Private ${Date.now()}`;
    const aliceLead = `Alice Lead ${Date.now()}`;

    await signIn(page, alice);
    await goTo(page, 'CRM');
    await addContactInBrowser(page, aliceContact, `a-${Date.now()}@alice.test`, 'Alice Company');
    await expect(page.getByText(aliceContact)).toBeVisible();
    await goTo(page, 'Leads');
    await addLeadInBrowser(page, aliceLead, `al-${Date.now()}@alice.test`);
    await expect(page.getByText(aliceLead)).toBeVisible();

    // Same browser tab, no reload: Alice signs out and Bob signs in.
    await signOut(page);
    // From here on, record whether anything of Alice's is EVER on screen, even for a split second.
    await startWatching(page, aliceContact);
    await startWatching(page, aliceLead);
    await startWatching(page, 'Alice Company');
    await signIn(page, bob);
    await goTo(page, 'CRM');
    await expect(page.getByText(/No contacts yet/)).toBeVisible();
    await expect(page.getByText(aliceContact)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0); // and no "workspace not found" error from a stale id
    await goTo(page, 'Leads');
    await expect(page.getByText(/No leads yet/)).toBeVisible();
    await expect(page.getByText(aliceLead)).toHaveCount(0);
    expect(await wasEverShown(page, aliceContact)).toBe(false);
    expect(await wasEverShown(page, aliceLead)).toBe(false);
    expect(await wasEverShown(page, 'Alice Company')).toBe(false);

    // Bob's own data, then back to Alice: she sees hers and none of Bob's.
    await goTo(page, 'CRM');
    const bobContact = `Bob Private ${Date.now()}`;
    await addContactInBrowser(page, bobContact, `b-${Date.now()}@bob.test`);
    await signOut(page);
    await signIn(page, alice);
    await goTo(page, 'CRM');
    await expect(page.getByText(aliceContact)).toBeVisible();
    await expect(page.getByText(bobContact)).toHaveCount(0);
  });

  test('switching workspace in the app shows only that workspace\'s data, without reloading the page', async ({ page }) => {
    const carol = await createVerifiedUser('carol'); // owns the shared workspace
    const dave = await createVerifiedUser('dave');   // works in his own workspace and in Carol's, as an admin
    const carolOrg = await personalOrganization(carol);
    const daveOrg = await personalOrganization(dave);
    await addToOrganization(carol, carolOrg.id, dave, 'ADMIN');
    const carolsContact = `Carol Workspace Contact ${Date.now()}`;
    const davesContact = `Dave Own Contact ${Date.now()}`;
    await createContactViaApi(carol, carolOrg.id, carolsContact, `c-${Date.now()}@carol.test`);
    await createContactViaApi(dave, daveOrg.id, davesContact, `d-${Date.now()}@dave.test`);

    await signIn(page, dave);
    await goTo(page, 'Team');
    await expect(page.getByLabel('Workspace')).toBeVisible(); // Dave belongs to two workspaces
    await goTo(page, 'CRM');
    await expect(page.getByText(davesContact)).toBeVisible();
    await expect(page.getByText(carolsContact)).toHaveCount(0);

    // Switch to Carol's workspace inside the app (no reload) and open the CRM again.
    await goTo(page, 'Team');
    await page.getByLabel('Workspace').selectOption({ label: carolOrg.name });
    await expect(page.getByText(carolOrg.name).first()).toBeVisible();
    await goTo(page, 'CRM');
    await expect(page.getByText(carolsContact)).toBeVisible();
    await expect(page.getByText(davesContact)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);

    // And back again.
    await goTo(page, 'Team');
    await page.getByLabel('Workspace').selectOption({ label: daveOrg.name });
    await goTo(page, 'CRM');
    await expect(page.getByText(davesContact)).toBeVisible();
    await expect(page.getByText(carolsContact)).toHaveCount(0);
  });

  test('a member who is removed loses the data at once and falls back to their own workspace', async ({ page }) => {
    const owner = await createVerifiedUser('owner');
    const member = await createVerifiedUser('member');
    const ownerOrg = await personalOrganization(owner);
    const memberOrg = await personalOrganization(member);
    await addToOrganization(owner, ownerOrg.id, member, 'MEMBER');
    const secret = `Owner Only Contact ${Date.now()}`;
    const own = `Member Own Contact ${Date.now()}`;
    await createContactViaApi(owner, ownerOrg.id, secret, `s-${Date.now()}@owner.test`);
    await createContactViaApi(member, memberOrg.id, own, `o-${Date.now()}@member.test`);

    await signIn(page, member);
    await goTo(page, 'Team');
    await page.getByLabel('Workspace').selectOption({ label: ownerOrg.name });
    await goTo(page, 'CRM');
    await expect(page.getByText(secret)).toBeVisible();

    // The owner removes the member while the member still has the owner's workspace open.
    await removeMember(owner, ownerOrg.id, member);

    // The member's next action: no data from the old workspace, no error, and their own workspace is back.
    await goTo(page, 'Leads');
    await goTo(page, 'CRM');
    await expect(page.getByText(own)).toBeVisible();
    await expect(page.getByText(secret)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
