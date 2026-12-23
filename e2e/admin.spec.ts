import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  createAdmin,
  createSupport,
  logIn,
  logOut,
  passwordLinkFor,
  uniqueName,
} from './helpers.ts';

// End-to-end tests for the admin screens (Step 4): managing accounts and categories.
// They log in with the demo accounts but only change accounts they create themselves.

/** Each run creates its own account, so the tests can be repeated. */
function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.floor(Math.random() * 1000)}@stubbi.local`;
}

test('an admin creates an account and the new user chooses their password from the email', async ({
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

  // ADR-012: the admin sees no password, only that a link was emailed.
  const created = page.getByRole('dialog', { name: 'User created' });
  await expect(created.getByRole('status')).toContainText('We emailed Tess Tester');
  await created.getByRole('button', { name: 'Done' }).click();
  // Found with the search: other tests' accounts can push it off the first page.
  await page.getByLabel('Search').fill(email);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('table').getByText(email)).toBeVisible();
  await logOut(page);

  // The new user opens the link from the email, chooses a password and logs in; as
  // Support they set up two-factor login first.
  const { path } = await passwordLinkFor(request, email);
  await choosePasswordWithLink(page, path, 'Tess!Tester9');
  await page.getByRole('link', { name: 'Log in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Tess!Tester9');
  await page.getByRole('button', { name: /log in/i }).click();
  await expect(page).toHaveURL(/\/two-factor\/setup$/);
});

/** Opens the emailed link and chooses a password on its page (ADR-012). */
async function choosePasswordWithLink(page: Page, path: string, password: string) {
  await page.goto(path);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Repeat new password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('heading', { name: 'Password saved' })).toBeVisible();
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

test('an admin finds a change in the audit log', async ({ page, request }) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  await logIn(page, admin);

  // Something to find: a new account, made by this admin.
  const email = uniqueEmail();
  const name = uniqueName('Logan');
  await page.getByRole('link', { name: 'Users' }).click();
  await page.getByRole('button', { name: 'New user' }).click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Role', { exact: true }).selectOption('SUPPORT');
  await page.getByRole('button', { name: 'Create user' }).click();
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  await page.getByLabel('Action').selectOption('USER_CREATED');
  await page.getByLabel('Done by').fill(admin.email);
  await page.getByRole('button', { name: 'Apply filters' }).click();

  const rows = page.getByRole('table', { name: 'Audit log' }).getByRole('row');
  // The heading row and the one account this admin created.
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('Account created');
  await expect(rows.nth(1)).toContainText(name);
  await expect(rows.nth(1)).toContainText(`${email}, Support`);
});
