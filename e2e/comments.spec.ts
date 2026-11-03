import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { SUPPORT, changeStatus, createRequester, logIn, logOut } from './helpers.ts';

// End-to-end test for comments, internal notes and attachments (Step 6): a support
// conversation with files, where the requester's reply moves a waiting ticket on and
// never shows them Support's internal note.

// A real 1×1 PNG image, so it passes the server's check of the file's first bytes.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** The status badge next to the ticket's heading. */
function statusOf(page: Page, title: string) {
  return page.getByRole('heading', { name: title }).locator('..');
}

test('a support conversation with files and an internal note', async ({ page, request }) => {
  const requester = await createRequester(request, 'Rhea Requester');
  const title = `E2E ticket ${Date.now()} printer prints blank pages`;
  const question = 'Which printer model is it?';
  const internalNote = 'Known driver issue, see the vendor bulletin.';
  const reply = 'It is the HP LaserJet on floor 2.';

  // 1. The requester opens a ticket with a screenshot.
  await logIn(page, requester.email, requester.password);
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('Every page comes out blank.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page
    .getByLabel('Files (optional)')
    .setInputFiles({ name: 'screenshot.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Create ticket' }).click();

  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  const files = page.getByRole('region', { name: 'Files' });
  await expect(files.getByRole('button', { name: 'Download screenshot.png' })).toBeVisible();
  await logOut(page);

  // 2. Support starts work, asks a question, and leaves an internal note.
  await logIn(page, SUPPORT.email, SUPPORT.password);
  await page.goto(ticketUrl);
  await changeStatus(page, 'Start work');
  await changeStatus(page, 'Ask requester', question);
  await expect(statusOf(page, title)).toContainText('Waiting on requester');

  await page.getByLabel('Comment', { exact: true }).fill(internalNote);
  await page.getByLabel(/Internal note/).check();
  await page.getByRole('button', { name: 'Add internal note' }).click();
  await expect(page.getByText(internalNote)).toBeVisible();
  await logOut(page);

  // 3. The requester sees the question but not the internal note, and replies with a file.
  await logIn(page, requester.email, requester.password);
  await page.goto(ticketUrl);
  await expect(page.getByText(question)).toBeVisible();
  await expect(page.getByText(internalNote)).toBeHidden();
  await expect(page.getByLabel(/Internal note/)).toHaveCount(0);

  // The screenshot downloads with its original name.
  const downloadPromise = page.waitForEvent('download');
  await files.getByRole('button', { name: 'Download screenshot.png' }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('screenshot.png');

  await page.getByLabel('Comment', { exact: true }).fill(reply);
  await page.getByLabel('Files (optional)').setInputFiles({
    name: 'printer.log',
    mimeType: 'text/plain',
    buffer: Buffer.from('ERROR 0x41 toner not detected\n'),
  });
  await page.getByRole('button', { name: 'Add comment' }).click();

  await expect(page.getByText(reply)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download printer.log' })).toBeVisible();
  // Replying to a waiting ticket hands it back to Support.
  await expect(statusOf(page, title)).toContainText('In progress');
  await logOut(page);

  // 4. Support sees the reply with its file, and the internal note is still there for them.
  await logIn(page, SUPPORT.email, SUPPORT.password);
  await page.goto(ticketUrl);
  await expect(page.getByText(reply)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download printer.log' })).toBeVisible();
  await expect(page.getByText(internalNote)).toBeVisible();
});
