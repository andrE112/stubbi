import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

// End-to-end test for the ticket lifecycle (Step 5): a requester opens a ticket, Support
// starts and resolves it, and the requester confirms the solution.
// The demo accounts are restored before the suite runs (see playwright.config.ts); the
// test's own accounts and tickets are removed afterwards (e2e/global-teardown.ts).
const ADMIN = { email: 'admin@stubbi.local', password: 'Stubbi!Demo1' };
const SUPPORT = { email: 'support@stubbi.local', password: 'Stubbi!Demo1' };
const NEW_PASSWORD = 'E2e!Requester1';

/**
 * Creates a requester through the API and sets their password, so the browser test can
 * start straight away. (The forced first-login change has its own test in admin.spec.ts.)
 */
async function createRequester(request: APIRequestContext, fullName: string) {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1000)}@stubbi.local`;

  const adminLogin = await request.post('/api/auth/login', { data: ADMIN });
  expect(adminLogin.ok()).toBe(true);
  const { accessToken } = (await adminLogin.json()) as { accessToken: string };

  const created = await request.post('/api/users', {
    data: { email, fullName, role: 'REQUESTER' },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(created.status()).toBe(201);
  const { temporaryPassword } = (await created.json()) as { temporaryPassword: string };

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

async function logIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /log in/i }).click();
  await expect(page.getByRole('button', { name: /log out/i })).toBeVisible();
}

async function logOut(page: Page) {
  await page.getByRole('button', { name: /log out/i }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Clicks a status button and confirms the dialog it opens, with an optional comment. */
async function changeStatus(page: Page, button: string, comment?: string) {
  await page
    .getByRole('group', { name: 'Ticket actions' })
    .getByRole('button', { name: button })
    .click();
  const dialog = page.getByRole('dialog');
  if (comment) await dialog.getByLabel(/^Comment/).fill(comment);
  await dialog.getByRole('button', { name: button }).click();
  await expect(dialog).toBeHidden();
}

test('a ticket goes from New to Closed, and only the people involved can see it', async ({
  page,
  request,
}) => {
  const requester = await createRequester(request, 'Rhea Requester');
  const stranger = await createRequester(request, 'Otto Other');
  const title = `E2E ticket ${Date.now()}`;
  const solution = 'Replaced the network cable.';

  // 1. The requester opens a ticket and suggests a high priority.
  await logIn(page, requester.email, requester.password);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('The printer on floor 2 does not print.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByLabel('Priority').selectOption('HIGH');
  await page.getByRole('button', { name: 'Create ticket' }).click();

  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  // Requesters cannot work on their own ticket.
  await expect(page.getByRole('button', { name: 'Start work' })).toBeHidden();
  await logOut(page);

  // 2. Support finds it among the unassigned tickets and starts work, which assigns it.
  await logIn(page, SUPPORT.email, SUPPORT.password);
  await page.getByRole('link', { name: 'Tickets', exact: true }).click();
  await page.getByRole('link', { name: 'Unassigned' }).click();
  await page.getByRole('link', { name: title }).click();

  await changeStatus(page, 'Start work');
  const details = page.locator('dl');
  await expect(details.getByText('Sam Support')).toBeVisible();
  await expect(page.getByRole('heading', { name: title }).locator('..')).toContainText(
    'In progress',
  );

  // 3. Support resolves it and explains the solution.
  await changeStatus(page, 'Resolve', solution);
  await expect(page.getByRole('heading', { name: title }).locator('..')).toContainText('Resolved');
  await logOut(page);

  // 4. Somebody else's requester does not even learn that the ticket exists.
  await logIn(page, stranger.email, stranger.password);
  await page.goto(ticketUrl);
  await expect(page.getByText('Ticket not found.')).toBeVisible();
  await logOut(page);

  // 5. The requester reads the solution and confirms it.
  await logIn(page, requester.email, requester.password);
  await page.goto(ticketUrl);
  await expect(page.getByText(solution)).toBeVisible();
  await changeStatus(page, 'Confirm solved');

  await expect(page.getByRole('heading', { name: title }).locator('..')).toContainText('Closed');
  // A closed ticket offers nobody anything more to do.
  await expect(page.getByRole('group', { name: 'Ticket actions' }).getByRole('button')).toHaveCount(
    0,
  );
});
