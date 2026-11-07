import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

// Helpers shared by the end-to-end tests: the demo accounts, logging in and out, a fresh
// requester (or Support user) per test, and changing a ticket's status through its dialog.
//
// Tests never change the demo accounts (admin@, support@, requester@stubbi.local), so
// they keep working for the author after a test run. Whatever a test changes belongs to
// an account of its own, "e2e-…@stubbi.local", which the teardown deletes again.
export const ADMIN = { email: 'admin@stubbi.local', password: 'Stubbi!Demo1' };
export const SUPPORT = { email: 'support@stubbi.local', password: 'Stubbi!Demo1' };
const NEW_PASSWORD = 'E2e!Requester1';

/**
 * Creates a user through the API, as an admin would: a requester unless another role is
 * given. The account still has its temporary password, so the first login asks for a new one.
 */
export async function createUserWithTemporaryPassword(
  request: APIRequestContext,
  fullName: string,
  role: 'REQUESTER' | 'SUPPORT' = 'REQUESTER',
) {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1000)}@stubbi.local`;

  const adminLogin = await request.post('/api/auth/login', { data: ADMIN });
  expect(adminLogin.ok()).toBe(true);
  const { accessToken } = (await adminLogin.json()) as { accessToken: string };

  const created = await request.post('/api/users', {
    data: { email, fullName, role },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(created.status()).toBe(201);
  const { temporaryPassword } = (await created.json()) as { temporaryPassword: string };
  return { email, temporaryPassword };
}

/**
 * Creates a requester through the API and sets their password, so the browser test can
 * start straight away. (The forced first-login change has its own tests in auth.spec.ts
 * and admin.spec.ts.)
 */
export function createRequester(request: APIRequestContext, fullName: string) {
  return createReadyUser(request, fullName, 'REQUESTER');
}

/** Like createRequester(), but a Support user: for tests that need staff of their own. */
export function createSupport(request: APIRequestContext, fullName: string) {
  return createReadyUser(request, fullName, 'SUPPORT');
}

async function createReadyUser(
  request: APIRequestContext,
  fullName: string,
  role: 'REQUESTER' | 'SUPPORT',
) {
  const { email, temporaryPassword } = await createUserWithTemporaryPassword(
    request,
    fullName,
    role,
  );

  const userLogin = await request.post('/api/auth/login', {
    data: { email, password: temporaryPassword },
  });
  const user = (await userLogin.json()) as { accessToken: string };
  const changed = await request.post('/api/auth/password', {
    data: { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD },
    headers: { Authorization: `Bearer ${user.accessToken}` },
  });
  expect(changed.ok()).toBe(true);

  return { email, password: NEW_PASSWORD };
}

export async function logIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /log in/i }).click();
  await expect(page.getByRole('button', { name: /log out/i })).toBeVisible();
}

export async function logOut(page: Page) {
  await page.getByRole('button', { name: /log out/i }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Clicks a status button and confirms the dialog it opens, with an optional comment. */
export async function changeStatus(page: Page, button: string, comment?: string) {
  await page
    .getByRole('group', { name: 'Ticket actions' })
    .getByRole('button', { name: button })
    .click();
  const dialog = page.getByRole('dialog');
  if (comment) await dialog.getByLabel(/^Comment/).fill(comment);
  await dialog.getByRole('button', { name: button }).click();
  await expect(dialog).toBeHidden();
}
