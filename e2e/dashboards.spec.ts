import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ADMIN, changeStatus, createRequester, createSupport, logIn, logOut } from './helpers.ts';

// End-to-end tests for the dashboards and the reports (Step 8): each role lands on its
// own dashboard after logging in, and an admin reads the report for a range of days and
// exports its tickets as a CSV file.

test('requester and Support land on dashboards that show their tickets', async ({
  page,
  request,
}) => {
  const requester = await createRequester(request, 'Dora Dashboard');
  const support = await createSupport(request, 'Sven Support');
  const title = `E2E ticket ${Date.now()} projector flickers`;

  // 1. A new requester's dashboard is empty; a ticket they create shows up on it.
  await logIn(page, requester.email, requester.password);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('You have no tickets yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Create a ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('It flickers every few seconds.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  const ticketId = ticketUrl.split('/').pop();

  await page.getByRole('link', { name: 'Dashboard' }).click();
  const recent = page.getByRole('region', { name: /^Recently updated/ });
  await expect(recent.getByRole('link', { name: `#${ticketId} ${title}` })).toBeVisible();
  await logOut(page);

  // 2. Support starts work on it and asks a question: it is on their dashboard now.
  await logIn(page, support.email, support.password);
  await expect(page.getByText('No active ticket is assigned to you.')).toBeVisible();
  await page.goto(ticketUrl);
  await changeStatus(page, 'Start work');
  await changeStatus(page, 'Ask requester', 'Which projector is it?');

  await page.getByRole('link', { name: 'Dashboard' }).click();
  const assigned = page.getByRole('region', { name: /^Assigned to me \(1\)/ });
  await expect(assigned.getByRole('link', { name: `#${ticketId} ${title}` })).toBeVisible();
  await expect(assigned.getByText('Waiting on requester')).toBeVisible();
  // The overview of all tickets is for admins only.
  await expect(page.getByRole('heading', { name: 'All tickets now' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Reports' })).toHaveCount(0);
  await logOut(page);

  // 3. The requester's dashboard now says that something waits for them.
  await logIn(page, requester.email, requester.password);
  const waiting = page.getByRole('region', { name: /^Waiting on you \(1\)/ });
  await waiting.getByRole('link', { name: `#${ticketId} ${title}` }).click();
  await expect(page).toHaveURL(ticketUrl);
});

test('an admin sees the overview, reads a report and exports its tickets', async ({
  page,
  request,
}) => {
  // A ticket of today, so the report and the export have something of this test's own.
  const requester = await createRequester(request, 'Rex Report');
  const title = `E2E ticket ${Date.now()} = "quoted", export me`;
  await logIn(page, requester.email, requester.password);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('For the report.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketId = new URL(page.url()).pathname.split('/').pop();
  await logOut(page);

  // The admin's dashboard has the overview of all tickets, with every number printed.
  await logIn(page, ADMIN.email, ADMIN.password);
  await expect(page.getByRole('heading', { name: 'All tickets now' })).toBeVisible();
  const byStatus = page.getByRole('figure', { name: 'Open tickets by status' });
  await expect(byStatus.getByRole('listitem')).toHaveCount(4);
  await expect(byStatus.getByRole('listitem').first()).toHaveText(/^New\d+$/);
  await expect(page.getByText(/^Closed so far: \d+$/)).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Active tickets per person' })).toBeVisible();

  // From there to the reports: the last 30 days first, then the last 7.
  await page.getByRole('link', { name: 'Reports over time and export' }).click();
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
  const range = page.getByRole('navigation', { name: 'Range' });
  await expect(range.getByRole('link', { name: 'Last 30 days' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await range.getByRole('link', { name: 'Last 7 days' }).click();
  await expect(page).toHaveURL(/range=7d/);
  await expect(page.getByText(/\(7 days\)/)).toBeVisible();

  // The time line can be read with the keyboard, and has its numbers in a table too.
  const chart = page.getByRole('figure', { name: 'Tickets created and resolved per day' });
  await chart.getByRole('group', { name: /Use the left and right arrow keys/ }).focus();
  await expect(chart.getByRole('status')).toContainText('Created');
  await chart.getByText('Show as a table').click();
  await expect(chart.getByRole('row')).toHaveCount(8);

  // A range typed backwards is explained instead of loaded.
  await page.getByLabel('From', { exact: true }).fill('2026-10-31');
  await page.getByLabel('To', { exact: true }).fill('2026-10-01');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'The last day must not be before the first day.',
  );

  // The export: a CSV file named after the range, with this test's ticket in it. Its
  // title has a comma and quotes, which must not break the row apart.
  await range.getByRole('link', { name: 'Last 7 days' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export these tickets (CSV)' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^stubbi-tickets-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('Number,Title,Status,Priority,Category,Requester');
  const row = csv.split('\r\n').find((line) => line.startsWith(`${ticketId},`));
  // The title is wrapped in quotes, with its own quotes doubled.
  expect(row).toContain(`"${title.replaceAll('"', '""')}"`);
  expect(row).toContain(',New,Medium,');
  expect(row).toContain(',Rex Report,');
});
