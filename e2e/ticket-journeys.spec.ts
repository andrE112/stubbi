import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  changeStatus,
  createRequester,
  createSupport,
  createTicket,
  logIn,
  logOut,
  uniqueName,
} from './helpers.ts';

// End-to-end tests for the parts of the ticket lifecycle (docs/vision-and-features.md §5)
// and the ticket list (F-07) that tickets.spec.ts doesn't walk through: a question to the
// requester and a reopened solution, closing with a reason, and searching, filtering,
// sorting and paging the list (Step 10).

/** The status shown next to the ticket's title. */
function statusOf(page: Page, title: string) {
  return page.getByRole('heading', { name: title }).locator('..');
}

test('Support asks a question, the reply resumes the work, and the requester reopens a solution', async ({
  page,
  request,
}) => {
  const support = await createSupport(request, uniqueName('Sam'));
  const requester = await createRequester(request, uniqueName('Rhea'));
  const title = uniqueName('Printer jams');
  const ticketUrl = await createTicket(request, requester, title);

  // 1. Support starts and asks for what is missing: the ticket now waits on the requester.
  await logIn(page, support);
  await page.goto(ticketUrl);
  await changeStatus(page, 'Start work');
  await changeStatus(page, 'Ask requester', 'Which printer is it?');
  await expect(statusOf(page, title)).toContainText('Waiting on requester');
  await logOut(page);

  // 2. The requester's answer puts it back to In progress by itself.
  await logIn(page, requester);
  await page.goto(ticketUrl);
  await expect(page.getByText('Which printer is it?')).toBeVisible();
  await page.getByLabel('Comment', { exact: true }).fill('The one on floor 2.');
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(statusOf(page, title)).toContainText('In progress');
  await logOut(page);

  // 3. Support resolves it.
  await logIn(page, support);
  await page.goto(ticketUrl);
  await changeStatus(page, 'Resolve', 'Cleaned the rollers.');
  await expect(statusOf(page, title)).toContainText('Resolved');
  await logOut(page);

  // 4. It didn't help: the requester reopens it with a reason, and it is In progress again.
  await logIn(page, requester);
  await page.goto(ticketUrl);
  await changeStatus(page, 'Reopen', 'It still jams on every second page.');
  await expect(statusOf(page, title)).toContainText('In progress');
  await expect(page.getByText('It still jams on every second page.')).toBeVisible();
});

test('Support closes a duplicate, and afterwards nobody can change the ticket', async ({
  page,
  request,
}) => {
  const support = await createSupport(request, uniqueName('Sam'));
  const requester = await createRequester(request, uniqueName('Rhea'));
  const title = uniqueName('VPN is down');
  const ticketUrl = await createTicket(request, requester, title);

  await logIn(page, support);
  await page.goto(ticketUrl);
  // Closing without a solution waits in the "…" menu of the ticket's actions.
  await page
    .getByRole('group', { name: 'Ticket actions' })
    .getByRole('button', { name: 'More actions' })
    .click();
  await page.getByRole('button', { name: 'Close as…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').selectOption('DUPLICATE');
  await dialog.getByLabel(/^Comment/).fill('Same as the VPN ticket from this morning.');
  await dialog.getByRole('button', { name: 'Close as…' }).click();
  await expect(dialog).toBeHidden();

  await expect(statusOf(page, title)).toContainText('Closed');
  await expect(page.locator('dl')).toContainText('Duplicate');
  await expect(page.getByText('This ticket is closed.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Ticket actions' }).getByRole('button')).toHaveCount(
    0,
  );
  await logOut(page);

  // The requester can read it, but neither comment nor reopen.
  await logIn(page, requester);
  await page.goto(ticketUrl);
  await expect(statusOf(page, title)).toContainText('Closed');
  await expect(page.getByText('This ticket is closed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add comment' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reopen' })).toHaveCount(0);
});

test('the ticket list searches, filters, sorts and grows while scrolling', async ({
  page,
  request,
}) => {
  // A requester of their own sees exactly these tickets: 21 (one more than a page holds),
  // two of them urgent, one about a printer.
  const requester = await createRequester(request, uniqueName('Rhea'));
  const tag = uniqueName('List').split(' ')[1];
  for (let number = 1; number <= 20; number += 1) {
    const title = `Ticket ${tag} ${String(number).padStart(2, '0')}`;
    await createTicket(request, requester, title, number <= 2 ? 'URGENT' : 'MEDIUM');
  }
  await createTicket(request, requester, `Printer ${tag} out of toner`);

  await logIn(page, requester);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'My tickets' })
    .click();
  const rows = page.locator('tbody tr');

  // Infinite scrolling: 20 at first; scrolling to the end of the list loads the 21st by
  // itself, and the address remembers it.
  await expect(page.getByText('Showing 20 of 21 tickets')).toBeVisible();
  await expect(rows).toHaveCount(20);
  await page.getByRole('button', { name: 'Load more' }).scrollIntoViewIfNeeded();
  await expect(rows).toHaveCount(21);
  await expect(page.getByText('All 21 tickets shown')).toBeVisible();
  await expect(page).toHaveURL(/pages=2/);

  // Sorting by title: A to Z puts the printer ticket last, Z to A first.
  const titleHeading = page.getByRole('columnheader', { name: /Title/ });
  await titleHeading.getByRole('button').click();
  await expect(titleHeading).toHaveAttribute('aria-sort', 'ascending');
  await expect(rows.first()).toContainText(`Printer ${tag}`);
  await titleHeading.getByRole('button').click();
  await expect(titleHeading).toHaveAttribute('aria-sort', 'descending');
  await expect(rows.first()).toContainText(`Ticket ${tag} 20`);

  // Searching finds the one ticket with the word.
  const filters = page.getByRole('form', { name: 'Filter tickets' });
  await filters.getByLabel('Search').fill('toner');
  // Enter searches at once; otherwise it waits for a pause in typing.
  await filters.getByLabel('Search').press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`Printer ${tag} out of toner`);

  // Filtering by priority, without the search: the two urgent ones.
  await filters.getByLabel('Search').fill('');
  // A dropdown applies as soon as it is chosen.
  await filters.getByLabel('Priority').selectOption('URGENT');
  await expect(rows).toHaveCount(2);
  // A list that fits needs no "Load more".
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});
