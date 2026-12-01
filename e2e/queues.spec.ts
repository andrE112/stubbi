import { expect, test } from '@playwright/test';
import {
  createAdmin,
  createRequester,
  createSupport,
  logIn,
  logOut,
  uniqueName,
} from './helpers.ts';

// End-to-end test for team queues (Step 9, F-24): the admin gives a category a team, a
// requester's new ticket in it lands in the team's queue, and a team member takes it.
// The group, category and ticket names start with "E2E group ", "E2E category " and
// "E2E ticket ", so the teardown removes them again (e2e/global-teardown.ts); the demo
// categories are never changed.

test("a category's new tickets wait in its team's queue until a member takes one", async ({
  page,
  request,
}) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  const stamp = Date.now();
  const groupName = `E2E group ${stamp} network`;
  const categoryName = `E2E category ${stamp} Wi-Fi`;
  const title = `E2E ticket ${stamp} Wi-Fi drops every few minutes`;
  // A name of its own: left-over accounts from other runs must not be picked instead.
  const memberName = `Nina ${stamp}`;
  const member = await createSupport(request, memberName);
  const requester = await createRequester(request, 'Quinn Queue');

  // 1. The admin creates the team with Nina in it, and a category that sends to it.
  await logIn(page, admin);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Groups' }).click();
  await page.getByLabel('Name', { exact: true }).fill(groupName);
  await page.getByRole('button', { name: 'Create group' }).click();
  const group = page.getByRole('region', { name: groupName });
  await expect(group.getByText('Queue: nothing waiting')).toBeVisible();
  await group.getByLabel('Add a member', { exact: true }).selectOption({ label: memberName });
  await group.getByRole('button', { name: 'Add' }).click();
  await expect(group.getByRole('list', { name: 'Members' })).toContainText(memberName);

  await nav.getByRole('link', { name: 'Categories' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Name' }).fill(categoryName);
  await page.getByLabel(/^Team/).selectOption({ label: groupName });
  await page.getByRole('button', { name: 'Add category' }).click();
  const row = page.getByRole('row', { name: new RegExp(categoryName) });
  await expect(row).toContainText(groupName);
  await logOut(page);

  // 2. The requester reports a problem in that category.
  await logIn(page, requester);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('Since the router was moved.');
  await page.getByLabel('Category').selectOption({ label: categoryName });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  await logOut(page);

  // 3. Nina finds it in her teams' queue and takes it: its page opens with her assigned.
  await logIn(page, member);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Tickets' })
    .click();
  await page
    .getByRole('navigation', { name: 'Ticket views' })
    .getByRole('link', { name: "My teams' queue" })
    .click();
  await page.getByRole('button', { name: new RegExp(`^Take it: #\\d+ ${title}$`) }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
  // Support and Admin see the assignees in the bar under the title (the details don't
  // repeat them).
  const assignees = page.getByRole('form', { name: 'Assign ticket' });
  await expect(assignees).toContainText(memberName);
  await expect(assignees).toContainText(groupName);
  // The history says the team got it automatically, and that Nina took it.
  await expect(page.getByText(/The system/)).toBeVisible();

  // 4. The queue is empty again.
  await page.goto('/tickets?assignee=queue');
  await expect(page.getByText(title)).toHaveCount(0);
});
