import { expect, test } from '@playwright/test';
import { createAdmin, createUserWithTemporaryPassword, enterCode, uniqueName } from './helpers.ts';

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

  await page.getByRole('button', { name: /log out/i }).click();

  await expect(page).toHaveURL(/\/login/);
});

test('a new user must choose a password before using the app', async ({ page, request }) => {
  const user = await createUserWithTemporaryPassword(request, 'Nina Newcomer');
  await page.goto('/login');
  await fillLogin(page, user.email, user.temporaryPassword);

  // The new account still has the temporary password.
  await expect(page).toHaveURL(/\/change-password/);

  // Trying to leave keeps the user on the change-password page.
  await page.goto('/');
  await expect(page).toHaveURL(/\/change-password/);

  const newPassword = 'Fresh!Start9';
  await page.getByLabel('Current password', { exact: true }).fill(user.temporaryPassword);
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await page.getByLabel('Repeat new password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: /change password|save/i }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Nina Newcomer')).toBeVisible();
});
