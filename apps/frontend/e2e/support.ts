import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { expect, type Page } from '@playwright/test';

// Helpers for the browser tests. Everything a person would do in the browser is done in the browser;
// only setup that has no screen (creating test accounts quickly, "clicking" an email) goes through the API.

export const API = process.env.E2E_API_URL || 'http://localhost:3000';
const PASSWORD = 'Str0ng!Passw0rd';
const stamp = Date.now();
let counter = 0;

// The built API code is used to do what the person does in their mailbox: obtain a verification link.
const here = path.dirname(fileURLToPath(import.meta.url));
const apiRequire = createRequire(path.resolve(here, '../../api/package.json'));
export const apiDist = (file: string) => apiRequire(path.resolve(here, '../../api/dist', file));

export interface TestUser {
  label: string;
  name: string;
  email: string;
  password: string;
  id: string;
  token: string;
}

// Registration is limited per IP, so clear the counters before creating accounts.
async function resetRateLimits() {
  if (!process.env.REDIS_URL) return;
  const Redis = apiRequire('ioredis');
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushall();
  await redis.quit();
}

async function api(method: string, route: string, token?: string, body?: unknown) {
  const res = await fetch(`${API}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json: any = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}

export async function createUser(label: string): Promise<TestUser> {
  await resetRateLimits();
  const email = `e2e-${label}-${stamp}-${++counter}@example.com`;
  const name = `E2E ${label}`;
  const r = await api('POST', '/api/auth/register', undefined, { email, name, password: PASSWORD, confirmPassword: PASSWORD, acceptTerms: true });
  if (r.status !== 201) throw new Error(`could not register ${label}: ${r.status} ${JSON.stringify(r.json)}`);
  const token = r.json.data.accessToken as string;
  const me = await api('GET', '/api/auth/me', token);
  return { label, name, email, password: PASSWORD, id: me.json.data.user.id, token };
}

// A fresh, valid link token for the account, as if the person had received the verification email.
export async function newVerificationToken(user: TestUser): Promise<string> {
  const { PasswordResetService } = apiDist('auth/services/password-reset.service.js');
  const token = await PasswordResetService.createEmailVerificationToken(user.id, user.email);
  if (!token) throw new Error('could not create a verification token');
  return token;
}

export async function createVerifiedUser(label: string): Promise<TestUser> {
  const user = await createUser(label);
  const raw = await newVerificationToken(user);
  const r = await api('POST', '/api/auth/verify-email', undefined, { token: raw });
  if (r.status !== 200) throw new Error(`could not verify ${label}`);
  return user;
}

// Whether the account counts as verified, asked of the real API (unverified accounts get 403 here).
export async function isVerified(user: TestUser): Promise<boolean> {
  return (await api('GET', '/api/team/invitations', user.token)).status === 200;
}

export async function personalOrganization(user: TestUser): Promise<{ id: string; name: string }> {
  const r = await api('GET', '/api/team/organizations', user.token);
  return r.json.data.organizations.find((o: any) => o.isPersonal);
}

// Brings `user` into `organizationId` with `role`, through the real invitation flow (both must be verified).
export async function addToOrganization(owner: TestUser, organizationId: string, user: TestUser, role: 'ADMIN' | 'MEMBER') {
  const invited = await api('POST', `/api/team/organizations/${organizationId}/invitations`, owner.token, { email: user.email, role });
  const token = new URL(invited.json.data.invitationLink).searchParams.get('token');
  const accepted = await api('POST', '/api/team/invitations/accept', user.token, { token });
  if (accepted.status !== 200) throw new Error(`could not add ${user.label}: ${accepted.status}`);
}

export async function removeMember(owner: TestUser, organizationId: string, member: TestUser) {
  const details = await api('GET', `/api/team/organizations/${organizationId}`, owner.token);
  const row = details.json.data.members.find((m: any) => m.userId === member.id);
  const r = await api('DELETE', `/api/team/organizations/${organizationId}/members/${row.id}`, owner.token);
  if (r.status !== 200) throw new Error(`could not remove ${member.label}: ${r.status}`);
}

export async function createContactViaApi(user: TestUser, organizationId: string, name: string, email: string) {
  const r = await api('POST', `/api/organizations/${organizationId}/crm/contacts`, user.token, { name, email });
  if (r.status !== 201) throw new Error(`could not create contact: ${r.status}`);
}

// ---- things a person does in the browser ----

export async function signIn(page: Page, user: TestUser) {
  // After signing out the app is already on the login page: stay there (no reload), like a real person.
  if (!page.url().includes('/login')) await page.goto('/login');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

// Signs out from wherever the person is, without reloading the page.
export async function signOut(page: Page) {
  const direct = page.getByRole('button', { name: 'Sign out' });
  if (!(await direct.isVisible())) await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

export async function addContactInBrowser(page: Page, name: string, email: string, company?: string) {
  await page.getByRole('button', { name: 'Add Contact' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add contact' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Email').fill(email);
  if (company) await dialog.getByLabel('Company').fill(company);
  await dialog.getByRole('button', { name: 'Add contact' }).click();
  await expect(dialog).toBeHidden();
}

export async function addLeadInBrowser(page: Page, name: string, email: string) {
  await page.getByRole('button', { name: 'Add Lead' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add lead' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByRole('button', { name: 'Add lead' }).click();
  await expect(dialog).toBeHidden();
}

// Opens a section by clicking its link, without reloading the page: the side navigation on the pages
// that have it, or the account page's own links right after signing in.
export async function goTo(page: Page, name: 'CRM' | 'Leads' | 'Messages' | 'Appointments' | 'Billing' | 'Settings' | 'Reports' | 'Analytics' | 'Team') {
  const sideLink = page.getByRole('link', { name, exact: true });
  const accountPageLink = name === 'Team' ? page.getByRole('link', { name: 'Manage your team' }) : sideLink;
  await sideLink.or(accountPageLink).first().click();
}

// ---- catching things that are on screen only for a moment ----

// Starts recording whether `text` ever appears anywhere in the page, even for a few milliseconds.
// Only checking the final screen would miss a brief flash of someone else's data.
export async function startWatching(page: Page, text: string) {
  await page.evaluate((needle) => {
    const w = window as unknown as { __seen?: Record<string, boolean> };
    w.__seen = w.__seen || {};
    const check = () => {
      if (document.body.innerText.includes(needle)) w.__seen![needle] = true;
    };
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true });
    check();
  }, text);
}

export async function wasEverShown(page: Page, text: string): Promise<boolean> {
  return page.evaluate((needle) => !!(window as unknown as { __seen?: Record<string, boolean> }).__seen?.[needle], text);
}
