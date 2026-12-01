import { expect, test } from '@playwright/test';
import { SUPPORT, createAdmin, createSupport, logIn, openProfile, uniqueName } from './helpers.ts';

// End-to-end tests for the profile statistics (F-22): everyone sees their own numbers on
// "Your profile", and an admin opens another person's by clicking their name. The tests
// only read; the exact numbers are checked by the backend and frontend unit tests.

test('Support sees their own statistics on their profile', async ({ page, request }) => {
  await logIn(page, await createSupport(request, uniqueName('Sam')));
  await openProfile(page);

  await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible();
  await expect(page.getByText('Active tickets', { exact: true })).toBeVisible();
  await expect(page.getByText('Solved, confirmed by the requester')).toBeVisible();
  await expect(
    page.getByRole('figure', { name: 'Tickets closed per week, last 12 weeks' }),
  ).toBeVisible();
  // Names are plain text for Support: no profile links.
  await expect(page.locator('main a[href^="/users/"]')).toHaveCount(0);
});

test("an admin opens another person's statistics from the Users list", async ({
  page,
  request,
}) => {
  await logIn(page, await createAdmin(request, uniqueName('Ada')));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users' }).click();
  await page.getByLabel('Search').fill(SUPPORT.email);
  await page.getByRole('button', { name: 'Apply filters' }).click();

  // Wait for the filtered list, open that account's panel, then its statistics.
  const row = page.getByRole('row', { name: new RegExp(SUPPORT.email) });
  await row.getByRole('button').first().click();
  await page.getByRole('link', { name: 'View statistics' }).click();
  await expect(page).toHaveURL(/\/users\/\d+$/);
  // The statistics page first: until it has replaced the Users page, the email shows
  // twice there (in the row and in the panel).
  await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible();
  await expect(page.getByText(SUPPORT.email)).toBeVisible();
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
});
