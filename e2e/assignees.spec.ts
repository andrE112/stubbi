import { expect, test } from '@playwright/test';
import {
  changeStatus,
  createRequester,
  createSupport,
  logIn,
  logOut,
  uniqueName,
} from './helpers.ts';

// End-to-end test for several assignees and @-mentions: Support assigns two people,
// starts the ticket (nobody else is added, the history names who started it) and
// mentions the requester in a comment by picking them from the suggestions.
test('several assignees, and mentioning a participant in a comment', async ({ page, request }) => {
  const support = await createSupport(request, uniqueName('Sam'));
  const requester = await createRequester(request, 'Rhea Requester');
  const title = `E2E ticket ${Date.now()} two people on it`;

  await logIn(page, requester);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('The VPN drops every hour.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  await logOut(page);

  // Support takes the ticket and adds the admin as a second assignee.
  await logIn(page, support);
  await page.goto(ticketUrl);
  await page.getByRole('button', { name: 'Assign to me' }).click();
  await expect(page.getByRole('button', { name: `Remove ${support.fullName}` })).toBeVisible();
  // "Add" in the assignees bar opens one dropdown with people and groups.
  const assignBar = page.getByRole('form', { name: 'Assign ticket' });
  await assignBar.getByRole('button', { name: 'Add', exact: true }).click();
  await assignBar.getByLabel('Person or group').selectOption({ label: 'Ada Admin' });
  await assignBar.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove Ada Admin' })).toBeVisible();

  // Starting work adds nobody else; the history says who started it.
  await changeStatus(page, 'Start work');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity).toContainText(`${support.fullName} assigned themself`);
  await expect(activity).toContainText(
    `${support.fullName} changed the status from New to In progress`,
  );
  // Support and Admin see the assignees in the bar under the title (the details don't
  // repeat them).
  await expect(assignBar).toContainText(support.fullName!);
  await expect(assignBar).toContainText('Ada Admin');

  // Typing @ suggests the ticket's participants; Tab picks the highlighted one.
  const comment = page.getByLabel('Comment', { exact: true });
  await comment.fill('');
  await comment.pressSequentially('Thanks @Rh');
  const suggestions = page.getByRole('listbox', { name: 'Mention someone' });
  await expect(suggestions.getByRole('option', { name: 'Rhea Requester' })).toBeVisible();
  await comment.press('Tab');
  await expect(comment).toHaveValue(/^Thanks \[@Rhea Requester\]\(mention:\d+\) $/);
  await page.getByRole('button', { name: 'Add comment' }).click();

  // The mention shows as a highlighted name, not as a link.
  await expect(activity.getByText('@Rhea Requester')).toBeVisible();
  await expect(activity.getByRole('link', { name: '@Rhea Requester' })).toHaveCount(0);
});
