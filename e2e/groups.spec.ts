import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createAdmin, createSupport, logIn, logOut, uniqueName } from './helpers.ts';

// End-to-end test for groups (F-21): the admin creates a group, a new Support user asks to
// join and the admin accepts. A ticket assigned to the group then shows its member, and a
// comment mentions the group by picking it from the suggestions.
// The group's name starts with "E2E group " and the ticket's title with "E2E ticket ", so
// the teardown removes both again (e2e/global-teardown.ts).

async function openGroups(page: Page) {
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Groups' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Groups' })).toBeVisible();
}

test('a group: asking to join, accepting, assigning a ticket and mentioning it', async ({
  page,
  request,
}) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  const groupName = `E2E group ${Date.now()}`;
  const title = `E2E ticket ${Date.now()} for a group`;
  const member = await createSupport(request, 'Gus Grouper');
  // The group's part of the Groups page: a section named by its heading.
  const group = page.getByRole('region', { name: groupName });

  // 1. The admin creates the group. Nobody is in it yet.
  await logIn(page, admin);
  await openGroups(page);
  await page.getByLabel('Name', { exact: true }).fill(groupName);
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(group.getByText('No members yet.')).toBeVisible();
  await logOut(page);

  // 2. The new Support user asks to join.
  await logIn(page, member);
  await openGroups(page);
  await group.getByRole('button', { name: 'Ask to join' }).click();
  await expect(group.getByText('Request sent')).toBeVisible();
  await expect(group.getByRole('button', { name: 'Withdraw' })).toBeVisible();
  await logOut(page);

  // 3. The admin accepts: the Support user is a member now.
  await logIn(page, admin);
  await openGroups(page);
  await group.getByRole('button', { name: 'Accept Gus Grouper' }).click();
  await expect(group.getByRole('list', { name: 'Members' })).toContainText('Gus Grouper');
  await expect(group.getByRole('button', { name: 'Accept Gus Grouper' })).toHaveCount(0);

  // 4. A ticket is assigned to the group, which shows with its member.
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('The switch in room 3 blinks orange.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);

  const assignBar = page.getByRole('form', { name: 'Assign ticket' });
  await assignBar.getByRole('button', { name: 'Add', exact: true }).click();
  await assignBar.getByLabel('Person or group').selectOption({ label: groupName });
  await assignBar.getByRole('button', { name: 'Assign', exact: true }).click();
  const assignedGroups = page.getByRole('list', { name: 'Assigned groups' });
  await expect(assignedGroups).toContainText(groupName);
  await expect(assignedGroups).toContainText('Gus Grouper');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity).toContainText(`${admin.fullName} assigned the group ${groupName}`);

  // 5. A comment mentions the group: typing @ suggests it, Tab picks it.
  const comment = page.getByLabel('Comment', { exact: true });
  await comment.fill('');
  await comment.pressSequentially(`Over to @${groupName}`);
  const suggestions = page.getByRole('listbox', { name: 'Mention someone' });
  await expect(suggestions.getByRole('option', { name: `${groupName} Group` })).toBeVisible();
  await comment.press('Tab');
  await expect(comment).toHaveValue(
    new RegExp(`^Over to \\[@${groupName}\\]\\(mention:group:\\d+\\) $`),
  );
  await page.getByRole('button', { name: 'Add comment' }).click();

  // The mention shows as a highlighted name, not as a link.
  await expect(activity.getByText(`@${groupName}`)).toBeVisible();
  await expect(activity.getByRole('link', { name: `@${groupName}` })).toHaveCount(0);
});
