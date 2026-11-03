import { expect, test } from '@playwright/test';

// End-to-end tests for logging in (Step 3). They use the seeded demo accounts, which
// the seed script restores before the suite runs (see playwright.config.ts).
const ADMIN = { email: 'admin@stubbi.local', password: 'Stubbi!Demo1' };
const REQUESTER = { email: 'requester@stubbi.local', password: 'Stubbi!Demo1' };

async function fillLogin(page: import('@playwright/test').Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /log in/i }).click();
}

test('a visitor is sent to the login page and back after logging in', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);

  await fillLogin(page, ADMIN.email, ADMIN.password);

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Ada Admin')).toBeVisible();
});

test('a wrong password shows the same message as an unknown email', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, ADMIN.email, 'Wrong!Password1');

  await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('logging out returns to the login page', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, ADMIN.email, ADMIN.password);
  await expect(page.getByText('Ada Admin')).toBeVisible();

  await page.getByRole('button', { name: /log out/i }).click();

  await expect(page).toHaveURL(/\/login/);
});

test('a new user must choose a password before using the app', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, REQUESTER.email, REQUESTER.password);

  // The seeded requester still has the temporary password.
  await expect(page).toHaveURL(/\/change-password/);

  // Trying to leave keeps the user on the change-password page.
  await page.goto('/');
  await expect(page).toHaveURL(/\/change-password/);

  const newPassword = 'Fresh!Start9';
  await page.getByLabel('Current password', { exact: true }).fill(REQUESTER.password);
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await page.getByLabel('Repeat new password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: /change password|save/i }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Rita Requester')).toBeVisible();
});
