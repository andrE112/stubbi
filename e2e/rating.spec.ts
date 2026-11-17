import { expect, test } from '@playwright/test';
import { ADMIN, changeStatus, createRequester, createSupport, logIn, logOut } from './helpers.ts';

// End-to-end test for the satisfaction rating (Step 9, F-23): Support solves a ticket, the
// requester confirms it and rates it once, and Support and the admin's reports see it.

test('a solved ticket is rated once by its requester, and the team sees the rating', async ({
  page,
  request,
}) => {
  const requester = await createRequester(request, 'Rosa Rating');
  const support = await createSupport(request, 'Stan Solver');

  // 1. The requester reports a problem.
  await logIn(page, requester.email, requester.password);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(`E2E ticket ${Date.now()} scanner sends blank pages`);
  await page.getByLabel('Description').fill('Every scan arrives empty.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  // Nothing to rate yet.
  await expect(page.getByRole('button', { name: 'Send rating' })).toHaveCount(0);
  await logOut(page);

  // 2. Support starts work and resolves it.
  await logIn(page, support.email, support.password);
  await page.goto(ticketUrl);
  await changeStatus(page, 'Start work');
  await changeStatus(page, 'Resolve', 'The scan profile was set to "no colour"; fixed.');
  await logOut(page);

  // 3. The requester confirms the solution and rates it: 5 stars and a comment.
  await logIn(page, requester.email, requester.password);
  await page.goto(ticketUrl);
  await changeStatus(page, 'Confirm solved');
  const form = page.getByRole('region', { name: 'How happy are you with the solution?' });
  await form.getByRole('radio', { name: 'Very happy, 5 of 5 stars' }).check();
  await form.getByLabel('Comment (optional)').fill('Fixed within the hour, thank you.');
  await form.getByRole('button', { name: 'Send rating' }).click();
  const given = page.getByRole('region', { name: 'Your rating' });
  await expect(given.getByRole('img', { name: '5 of 5 stars' })).toBeVisible();
  await expect(given).toContainText('Fixed within the hour, thank you.');
  // Once only: the form is gone.
  await expect(page.getByRole('button', { name: 'Send rating' })).toHaveCount(0);
  await logOut(page);

  // 4. Support sees the rating on the ticket and in the history.
  await logIn(page, support.email, support.password);
  await page.goto(ticketUrl);
  await expect(page.getByRole('region', { name: 'Satisfaction' })).toContainText(
    '5 of 5 from Rosa Rating',
  );
  await expect(page.getByText('rated the solution')).toBeVisible();
  await logOut(page);

  // 5. The admin's reports have a Satisfaction section with at least this rating.
  await logIn(page, ADMIN.email, ADMIN.password);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Reports' })
    .click();
  const satisfaction = page.getByRole('region', { name: 'Satisfaction' });
  await expect(satisfaction.getByText('Average rating')).toBeVisible();
  await expect(satisfaction.getByRole('figure', { name: 'Ratings by stars' })).toBeVisible();
});
