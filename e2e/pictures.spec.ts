import { expect, test } from '@playwright/test';
import { createRequester, logIn } from './helpers.ts';

// End-to-end test for pictures in the text: a picture added while writing is placed in
// the text and shows there, and clicking it opens the viewer, which goes through all of
// the ticket's pictures and closes with Escape.

// A real 1×1 PNG image, so it passes the server's check of the file's first bytes.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('pictures show in the text and open in the viewer', async ({ page, request }) => {
  const requester = await createRequester(request, 'Pia Picture');
  await logIn(page, requester.email, requester.password);

  // A new ticket with one picture: it is placed into the description at the cursor.
  await page.getByRole('link', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill(`E2E ticket ${Date.now()} screen goes black`);
  const description = page.getByLabel('Description');
  await description.fill('The screen looks like this:');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page
    .getByLabel('Files (optional)')
    .setInputFiles({ name: 'black screen.png', mimeType: 'image/png', buffer: PNG });
  await expect(description).toHaveValue(
    'The screen looks like this:\n![black screen.png](attachment:black%20screen.png)',
  );
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);

  const descriptionRegion = page.getByRole('region', { name: 'Description' });
  const placed = descriptionRegion.getByRole('button', { name: 'Open black screen.png' });
  await expect(placed.getByRole('img')).toBeVisible();

  // A comment with a second picture.
  await page
    .getByLabel('Files (optional)')
    .setInputFiles({ name: 'cable.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Add comment' }).click();
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(
    activity.getByRole('button', { name: 'Open cable.png' }).getByRole('img'),
  ).toBeVisible();

  // The viewer: the first picture of two, the arrow key goes to the next, Escape closes.
  await placed.click();
  const viewer = page.getByRole('dialog', { name: 'black screen.png' });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByText('1 / 2')).toBeVisible();
  await viewer.getByRole('button', { name: 'Zoom in' }).click();
  await expect(viewer.getByText('125%')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: 'cable.png' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
