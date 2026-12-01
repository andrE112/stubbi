import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  createAdmin,
  createRequester,
  createSupport,
  emailCountFor,
  enterCode,
  logOut,
  passwordLinkFor,
  uniqueName,
} from './helpers.ts';

// End-to-end tests for logging in (Step 3), with accounts made for the test. An admin
// uses two-factor login (ADR-010), so after the password comes the code; each test has an
// admin of its own, because a code works only once.

async function fillLogin(page: import('@playwright/test').Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /log in/i }).click();
}

test('a visitor is sent to the login page and back after logging in', async ({ page, request }) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);

  await fillLogin(page, admin.email, admin.password);
  await enterCode(page, admin);

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('banner').getByText(admin.fullName!)).toBeVisible();
});

test('a wrong password shows the same message as an unknown email', async ({ page, request }) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  await page.goto('/login');
  await fillLogin(page, admin.email, 'Wrong!Password1');

  await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('logging out returns to the login page', async ({ page, request }) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  await page.goto('/login');
  await fillLogin(page, admin.email, admin.password);
  await enterCode(page, admin);
  await expect(page.getByRole('banner').getByText(admin.fullName!)).toBeVisible();

  await logOut(page);
});

test('a forgotten password: the old one keeps working until a new one is set from the email', async ({
  page,
  request,
}) => {
  const person = await createRequester(request, uniqueName('Fiona'));
  const before = await emailCountFor(request, person.email);

  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  await page.getByLabel('Email').fill(person.email);
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists for this email');
  await expect.poll(() => emailCountFor(request, person.email)).toBe(before + 1);

  // Someone else could have asked: nothing changed, the old password still works.
  await page.goto('/login');
  await fillLogin(page, person.email, person.password);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await logOut(page);

  // Using the link sets the new password; the old one stops working.
  const { path } = await passwordLinkFor(request, person.email);
  await choosePasswordWithLink(page, path, 'Fresh!Start9');
  await page.goto('/login');
  await fillLogin(page, person.email, person.password);
  await expect(page.getByRole('alert')).toBeVisible();
  await fillLogin(page, person.email, 'Fresh!Start9');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

  // The link worked once.
  await logOut(page);
  await page.goto(path);
  await page.getByLabel('New password', { exact: true }).fill('Third!Time9');
  await page.getByLabel('Repeat new password', { exact: true }).fill('Third!Time9');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('alert')).toContainText('no longer valid');
});

test('after a password reset, two-factor login still asks for the code', async ({
  page,
  request,
}) => {
  const support = await createSupport(request, uniqueName('Sven'));
  const before = await emailCountFor(request, support.email);
  await request.post('/api/auth/password-forgotten', { data: { email: support.email } });
  // The email is sent just after the answer: wait for it before reading the link.
  await expect.poll(() => emailCountFor(request, support.email)).toBe(before + 1);

  const { path } = await passwordLinkFor(request, support.email);
  support.password = 'After!Reset9';
  await choosePasswordWithLink(page, path, support.password);

  await page.goto('/login');
  await fillLogin(page, support.email, support.password);
  // The authenticator code is still needed, from the same app as before.
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await enterCode(page, support);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
});

/** Opens the emailed link and chooses a password on its page (ADR-012). */
async function choosePasswordWithLink(page: Page, path: string, password: string) {
  await page.goto(path);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Repeat new password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('heading', { name: 'Password saved' })).toBeVisible();
}
