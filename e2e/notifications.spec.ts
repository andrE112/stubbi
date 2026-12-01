import { expect, test } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import {
  changeStatus,
  createRequester,
  createSupport,
  logIn,
  logOut,
  openProfile,
} from './helpers.ts';

// End-to-end tests for notifications (Step 7): Support's reply shows up in the requester's
// bell and as an email, and live on an open page. The emails are read back from Mailpit, the mail catcher that runs
// next to the database (compose.yaml; a service container in CI).
const MAILPIT = 'http://localhost:8025';

/** The subjects of the emails Mailpit caught for this address. */
async function emailSubjects(request: APIRequestContext, to: string): Promise<string[]> {
  const response = await request.get(`${MAILPIT}/api/v1/search`, {
    params: { query: `to:${to}` },
  });
  expect(response.ok(), 'Mailpit should be running (npm run db:up)').toBe(true);
  const { messages } = (await response.json()) as { messages: { Subject: string }[] };
  return messages.map((message) => message.Subject);
}

test('a reply reaches the requester in the bell and by email', async ({ page, request }) => {
  const requester = await createRequester(request, 'Nora Notified');
  const support = await createSupport(request, 'Sven Support');
  const title = `E2E ticket ${Date.now()} monitor stays black`;

  // 1. The requester opens a ticket; nobody has told them anything yet.
  await logIn(page, requester);
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName('Notifications');
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('It worked yesterday.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  const ticketId = ticketUrl.split('/').pop();
  await logOut(page);

  // 2. Support was told about the new ticket, starts work and replies.
  await logIn(page, support);
  await bell.click();
  const panel = page.getByRole('region', { name: 'Notifications' });
  await panel.getByRole('link', { name: `Nora Notified created #${ticketId} ${title}` }).click();
  await expect(page).toHaveURL(ticketUrl);
  await changeStatus(page, 'Start work');
  await page.getByLabel('Comment', { exact: true }).fill('Is the power cable plugged in?');
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.getByText('Is the power cable plugged in?')).toBeVisible();
  await logOut(page);

  // 3. The requester's bell counts both news; opening one marks it as read.
  await logIn(page, requester);
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');
  await bell.click();
  await expect(panel.getByRole('listitem')).toContainText([
    `Sven Support replied on #${ticketId} ${title}`,
    `Sven Support started working on #${ticketId} ${title}`,
  ]);
  await panel.getByRole('link', { name: /replied on/ }).click();
  await expect(page).toHaveURL(ticketUrl);
  await expect(panel).toBeHidden();
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');

  // 4. The Notifications page lists everything; "Mark all as read" empties the bell.
  await bell.click();
  await panel.getByRole('link', { name: 'See all notifications' }).click();
  await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByText('You have read everything.')).toBeVisible();
  await expect(bell).toHaveAccessibleName('Notifications');

  // 5. The same news arrived as emails, after the one that confirmed the ticket.
  await expect
    .poll(() => emailSubjects(request, requester.email))
    .toEqual(
      expect.arrayContaining([
        `We received your ticket #${ticketId} ${title}`,
        `Sven Support started working on #${ticketId} ${title}`,
        `Sven Support replied on #${ticketId} ${title}`,
      ]),
    );
});

test('a reply appears live, without reloading the page', async ({ page, browser, request }) => {
  const requester = await createRequester(request, 'Liv Live');
  const support = await createSupport(request, 'Sven Support');
  const title = `E2E ticket ${Date.now()} headset crackles`;
  const reply = 'Please try the other USB port.';

  // The requester opens a ticket and stays on its page.
  await logIn(page, requester);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('Since this morning.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName('Notifications');

  // Support works on it in a second browser window (a separate "context": its own login).
  const supportContext = await browser.newContext();
  const supportPage = await supportContext.newPage();
  await logIn(supportPage, support);
  await supportPage.goto(ticketUrl);
  await changeStatus(supportPage, 'Start work');
  await supportPage.getByLabel('Comment', { exact: true }).fill(reply);
  await supportPage.getByRole('button', { name: 'Add comment' }).click();
  await expect(supportPage.getByText(reply)).toBeVisible();

  // The requester's page was not touched: the reply, the new status and the bell's number
  // arrive by themselves.
  await expect(page.getByText(reply)).toBeVisible();
  await expect(page.getByRole('heading', { name: title }).locator('..')).toContainText(
    'In progress',
  );
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');

  // And the other way round: the requester's answer shows up on Support's page.
  await page.getByLabel('Comment', { exact: true }).fill('That fixed it, thank you!');
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(supportPage.getByText('That fixed it, thank you!')).toBeVisible();

  await supportContext.close();
});

test('no emails for someone who switched them off', async ({ page, request }) => {
  const requester = await createRequester(request, 'Quinn Quiet');
  const title = `E2E ticket ${Date.now()} keyboard types twice`;

  // The requester switches emails off on the profile page, then opens a ticket.
  await logIn(page, requester);
  await openProfile(page);
  const emailSwitch = page.getByLabel('Email me when something happens on my tickets');
  await expect(emailSwitch).toBeChecked();
  // The switch saves by itself: wait for that request before reloading the page.
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/notifications/preferences') &&
      response.request().method() === 'PUT',
  );
  await emailSwitch.uncheck();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(emailSwitch).not.toBeChecked();

  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('Every key comes out double.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);

  // Not even the confirmation email. Emails are sent a moment after the request, so
  // give one the time to arrive before looking.
  await page.waitForTimeout(1000);
  // (The only email is the one every new account gets, with its password link: ADR-012.)
  const subjects = await emailSubjects(request, requester.email);
  expect(subjects.filter((subject) => !subject.includes('choose your password'))).toEqual([]);
});
