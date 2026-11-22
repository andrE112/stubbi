import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createAdmin, createSupport, logIn, uniqueName } from './helpers.ts';

// End-to-end tests for the admin screens (Step 4): managing accounts and categories.
// They log in with the demo accounts but only change accounts they create themselves.

/** Each run creates its own account, so the tests can be repeated. */
function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.floor(Math.random() * 1000)}@stubbi.local`;
}

test('an admin creates an account and the new user must set their own password', async ({
  page,
  request,
}) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  const email = uniqueEmail();

  await logIn(page, admin);
  await page.getByRole('link', { name: 'Users' }).click();
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();

  await page.getByRole('button', { name: 'New user' }).click();
  await page.getByLabel('Full name').fill('Tess Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Role', { exact: true }).selectOption('SUPPORT');
  await page.getByRole('button', { name: 'Create user' }).click();

  // The temporary password is shown once, for the admin to pass on.
  const passwordField = page.getByTestId('temporary-password');
  await expect(passwordField).toBeVisible();
  const temporaryPassword = (await passwordField.innerText()).trim();
  expect(temporaryPassword.length).toBeGreaterThan(8);

  await page
    .getByRole('button', { name: /close|done/i })
    .first()
    .click();
  // Found with the search: other tests' accounts can push it off the first page.
  await page.getByLabel('Search').fill(email);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('table').getByText(email)).toBeVisible();

  // The new user can log in, and has to choose their own password first.
  await page.getByRole('button', { name: /log out/i }).click();
  await logInExpectingPasswordChange(page, email, temporaryPassword);
});

async function logInExpectingPasswordChange(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /log in/i }).click();

  await expect(page).toHaveURL(/\/change-password/);
}

test('support staff cannot reach the admin pages', async ({ page, request }) => {
  const support = await createSupport(request, uniqueName('Sam'));
  await logIn(page, support);

  // The links are not offered...
  await expect(page.getByRole('link', { name: 'Users' })).toBeHidden();

  // ...and typing the address does not help either.
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/forbidden/);
});

test('an admin adds a category and deactivates it again', async ({ page, request }) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  const name = `E2E category ${Date.now()}`;

  await logIn(page, admin);
  await page.getByRole('link', { name: 'Categories' }).click();

  // Scoped to the add form: "Rename <category>" buttons also contain the word "Name".
  const addForm = page.getByRole('region', { name: 'Add a category' });
  await addForm.getByLabel('Name', { exact: true }).fill(name);
  await addForm.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByText(name)).toBeVisible();

  await page.getByRole('button', { name: `Deactivate ${name}` }).click();
  await expect(page.getByRole('button', { name: `Reactivate ${name}` })).toBeVisible();
});
