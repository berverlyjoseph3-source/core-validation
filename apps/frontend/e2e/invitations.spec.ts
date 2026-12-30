import { expect, test, type Browser } from '@playwright/test';
import { createVerifiedUser, goTo, signIn, type TestUser } from './support';

// Each person gets their own browser window (context); every one is closed when the test ends.
async function openAs(browser: Browser, user: TestUser, opened: Array<{ close: () => Promise<void> }>) {
  const context = await browser.newContext();
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, user);
  return page;
}

const pathOf = (link: string) => link.replace(/^https?:\/\/[^/]+/, '');

async function sendInvitation(ownerPage: import('@playwright/test').Page, email: string) {
  await goTo(ownerPage, 'Team');
  await ownerPage.getByText('Invite Teammate').first().click();
  await ownerPage.getByPlaceholder('teammate@company.com').fill(email);
  await ownerPage.getByRole('button', { name: 'Send Invite' }).click();
  return ownerPage.getByRole('textbox', { name: 'Invitation link' }).inputValue();
}

test('an invitation: sent from the dialog, accepted through the link, and usable only once', async ({ browser }) => {
  const opened: Array<{ close: () => Promise<void> }> = [];
  try {
    const owner = await createVerifiedUser('inviter');
    const invitee = await createVerifiedUser('invitee');

    const ownerPage = await openAs(browser, owner, opened);
    const link = await sendInvitation(ownerPage, invitee.email);
    expect(link).toContain('/invitations/accept?token=');
    // No mail server is configured in tests: the development mailer reports success.
    await expect(ownerPage.getByText(`emailed ${invitee.email}`)).toBeVisible();

    // The invitee opens the link in their own window, signed in, and sees what they are joining.
    const inviteePage = await openAs(browser, invitee, opened);
    await inviteePage.goto(pathOf(link));
    await expect(inviteePage.getByText('You have been invited to join')).toBeVisible();
    await inviteePage.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(inviteePage).toHaveURL(/\/team/);
    await expect(inviteePage.getByLabel('Workspace')).toBeVisible(); // now in two workspaces

    // The link cannot be used again.
    await inviteePage.goto(pathOf(link));
    await expect(inviteePage.getByRole('alert')).toContainText(/invalid or has expired|no longer valid/i);
  } finally {
    await Promise.all(opened.map((c) => c.close()));
  }
});

test("someone else's invitation link does nothing for the wrong account", async ({ browser }) => {
  const opened: Array<{ close: () => Promise<void> }> = [];
  try {
    const owner = await createVerifiedUser('inviter2');
    const invitee = await createVerifiedUser('invitee2');
    const stranger = await createVerifiedUser('stranger2');

    const link = await sendInvitation(await openAs(browser, owner, opened), invitee.email);

    const strangerPage = await openAs(browser, stranger, opened);
    await strangerPage.goto(pathOf(link));
    await expect(strangerPage.getByRole('alert')).toContainText(/invalid or has expired|no longer valid/i);
    await expect(strangerPage.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
  } finally {
    await Promise.all(opened.map((c) => c.close()));
  }
});
