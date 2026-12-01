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

// One after the other, not side by side: both tests depend on the default table, which the
// first one changes (and the second one copies for a category).
test.describe.configure({ mode: 'serial' });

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
  await expect(
    page.getByRole('region', { name: 'Default times' }).getByRole('status'),
  ).toContainText('The targets were saved');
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

test("a category's own times: set by the admin, used for its new tickets", async ({
  page,
  request,
}) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  const requester = await createRequester(request, 'Cora Category');
  const support = await createSupport(request, 'Sid Support');
  const created = await request.post('/api/categories', {
    // "E2E category …": the clean-up after the tests deletes it, its times with it.
    data: { name: `E2E category ${Date.now()}` },
    headers: asAdmin(),
  });
  expect(created.status()).toBe(201);
  const category = (await created.json()) as { id: number; name: string };

  // 1. The admin gives the category its own table and makes Urgent faster in it.
  await logIn(page, admin);
  await page.getByRole('link', { name: 'SLA' }).click();
  await page.getByLabel('Add times for a category').selectOption({ label: category.name });
  await page.getByRole('button', { name: 'Add times' }).click();
  const own = page.getByRole('region', { name: category.name });
  // It starts as a copy of the default table.
  const urgentResponse = own.getByLabel(`${category.name}, Urgent: first response, hours`);
  await expect(urgentResponse).toHaveValue('1');
  await urgentResponse.fill('0.5');
  await own.getByRole('button', { name: `Save times for ${category.name}` }).click();
  await expect(own.getByRole('status')).toContainText(`The times for ${category.name} were saved`);
  await logOut(page);

  // 2. An urgent ticket in that category.
  await logIn(page, requester);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(`E2E ticket ${Date.now()} strange login prompt`);
  await page.getByLabel('Description').fill('A page asked for my password again.');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: category.name });
  await page.getByLabel('Priority').selectOption('URGENT');
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  await logOut(page);

  // 3. Support sees the category's time: 30 minutes to respond, not the default hour.
  await logIn(page, support);
  await page.goto(ticketUrl);
  const responseDue = page.locator('dt', { hasText: 'Response due' }).locator('+ dd');
  await expect(responseDue).toContainText(/due in (29|30) minutes/);
});
