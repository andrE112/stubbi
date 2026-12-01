import { expect, test } from '@playwright/test';
import {
  changeStatus,
  createRequester,
  createSupport,
  logIn,
  logOut,
  uniqueName,
} from './helpers.ts';

// End-to-end test for the ticket lifecycle (Step 5): a requester opens a ticket, Support
// starts and resolves it, and the requester confirms the solution.
// The demo accounts are restored before the suite runs (see playwright.config.ts); the
// test's own accounts and tickets are removed afterwards (e2e/global-teardown.ts).
test('a ticket goes from New to Closed, and only the people involved can see it', async ({
  page,
  request,
}) => {
  const support = await createSupport(request, uniqueName('Sam'));
  const requester = await createRequester(request, 'Rhea Requester');
  const stranger = await createRequester(request, 'Otto Other');
  const title = `E2E ticket ${Date.now()}`;
  const solution = 'Replaced the network cable.';

  // 1. The requester opens a ticket and suggests a high priority.
  await logIn(page, requester);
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
  await logIn(page, support);
  // The sidebar's link is read as "Tickets, 12 active" (the count of active tickets).
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^Tickets/ })
    .click();
  await page.getByRole('link', { name: 'Unassigned' }).click();
  await page.getByRole('link', { name: title }).click();

  await changeStatus(page, 'Start work');
  // Support and Admin see the assignees in the bar under the title (the details don't
  // repeat them).
  const assignBox = page.getByRole('form', { name: 'Assign ticket' });
  await expect(assignBox.getByText(support.fullName!)).toBeVisible();
  await expect(page.getByRole('heading', { name: title }).locator('..')).toContainText(
    'In progress',
  );

  // 3. Support resolves it and explains the solution.
  await changeStatus(page, 'Resolve', solution);
  await expect(page.getByRole('heading', { name: title }).locator('..')).toContainText('Resolved');
  await logOut(page);

  // 4. Somebody else's requester does not even learn that the ticket exists.
  await logIn(page, stranger);
  await page.goto(ticketUrl);
  await expect(page.getByText('Ticket not found.')).toBeVisible();
  await logOut(page);

  // 5. The requester reads the solution and confirms it.
  await logIn(page, requester);
  await page.goto(ticketUrl);
  await expect(page.getByText(solution)).toBeVisible();
  await changeStatus(page, 'Confirm solved');

  await expect(page.getByRole('heading', { name: title }).locator('..')).toContainText('Closed');
  // A closed ticket offers nobody anything more to do.
  await expect(page.getByRole('group', { name: 'Ticket actions' }).getByRole('button')).toHaveCount(
    0,
  );
});
