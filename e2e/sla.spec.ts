import { expect, test } from '@playwright/test';
import {
  asAdmin,
  createAdmin,
  createRequester,
  createSupport,
  logIn,
  logOut,
  uniqueName,
} from './helpers.ts';

// End-to-end test for the simple SLA (Step 9, F-18): an admin edits the targets, a new
// ticket gets its deadlines, Support sees them and the first response meet them, and a
// requester sees none of it.

// The targets are one setting for the whole app, and these tests run against the
// development database: note the targets before the test, and put exactly those back.
let targetsBefore: unknown;

test.beforeEach(async ({ request }) => {
  const response = await request.get('/api/sla-targets', { headers: asAdmin() });
  expect(response.ok()).toBe(true);
  targetsBefore = await response.json();
});

test.afterEach(async ({ request }) => {
  await request.put('/api/sla-targets', { data: { targets: targetsBefore }, headers: asAdmin() });
});

test('targets and deadlines, seen by Support but not by the requester', async ({
  page,
  request,
}) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  const requester = await createRequester(request, 'Sally Sla');
  const support = await createSupport(request, 'Sid Support');

  // 1. The admin makes Urgent tickets due for a first response within 15 minutes.
  await logIn(page, admin);
  await page.getByRole('link', { name: 'SLA' }).click();
  await expect(page.getByRole('heading', { name: 'SLA targets' })).toBeVisible();
  const urgentResponse = page.getByLabel('Urgent: first response, hours');
  await expect(urgentResponse).toHaveValue('1');
  await urgentResponse.fill('0.25');
  await page.getByRole('button', { name: 'Save targets' }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText('The targets were saved');
  await logOut(page);

  // 2. The requester reports an urgent problem, and sees no deadlines on it.
  await logIn(page, requester);
  await page.getByRole('link', { name: 'New ticket' }).click();
  const title = `E2E ticket ${Date.now()} server room too hot`;
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('The air conditioning stopped.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByLabel('Priority').selectOption('URGENT');
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  await expect(page.getByText('Response due')).toHaveCount(0);
  await logOut(page);

  // 3. Support sees the deadlines: 15 minutes to respond, still running.
  await logIn(page, support);
  await page.goto(ticketUrl);
  const responseDue = page.locator('dt', { hasText: 'Response due' }).locator('+ dd');
  await expect(responseDue).toContainText(/due in 1[45] minutes/);

  // 4. A public reply is the first response, in time: the response deadline is met.
  await page.getByLabel('Comment', { exact: true }).fill('A technician is on the way.');
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(responseDue).toContainText('Met');

  // 5. The "Overdue only" filter is in the list, and this ticket is not overdue. (That a
  //    ticket past its deadline shows up there is tested in the API's own tests, which can
  //    move a ticket into the past instead of waiting for it.)
  await page.goto('/tickets?overdue=true');
  await expect(page.getByLabel('Overdue only')).toBeChecked();
  await expect(page.getByRole('link', { name: title })).toHaveCount(0);
});
