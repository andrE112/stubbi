import { expect, test } from '@playwright/test';
import { createRequester, createSupport, logIn, logOut } from './helpers.ts';

// End-to-end tests for the knowledge base and full-text search (Step 9, F-19): Support
// writes articles, a requester finds the public one (and never the internal one), gets it
// suggested while writing a ticket, and Support links it in a reply. The ticket list finds
// a ticket by a word in its conversation.

test('an article is written, found, suggested and linked in a reply', async ({ page, request }) => {
  const support = await createSupport(request, 'Kim Knowledge');
  const requester = await createRequester(request, 'Remy Reader');
  // A made-up word, so the searches only find this test's articles and tickets.
  const word = `wobble${Date.now().toString(36)}`;
  const publicTitle = `E2E article ${word} keyboard repeats keys`;
  const internalTitle = `E2E article ${word} keyboard driver rollback`;

  // 1. Support writes a public and an internal article.
  await logIn(page, support.email, support.password);
  for (const [title, internal] of [
    [publicTitle, false],
    [internalTitle, true],
  ] as const) {
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Help' })
      .click();
    await page.getByRole('link', { name: 'Write an article' }).click();
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Category').selectOption({ index: 1 });
    await page.getByLabel('Text').fill('1. Unplug the keyboard.\n2. Plug it in **again**.');
    await page.getByLabel(/^Published/).check();
    if (internal) await page.getByLabel(/^Internal/).check();
    await page.getByRole('button', { name: 'Save article' }).click();
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  }
  await logOut(page);

  // 2. The requester finds the public article, and only that one.
  await logIn(page, requester.email, requester.password);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Help' }).click();
  await page.getByLabel('Search the articles').fill(`${word} keyboards`);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('link', { name: publicTitle })).toBeVisible();
  await expect(page.getByRole('link', { name: internalTitle })).toHaveCount(0);
  await page.getByRole('link', { name: publicTitle }).click();
  await expect(page.getByText('again', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Edit article' })).toHaveCount(0);

  // 3. Writing a ticket about it, the article is suggested under the title.
  await page.getByRole('link', { name: 'New ticket' }).click();
  const ticketTitle = `E2E ticket ${word} keyboard repeats every key`;
  await page.getByLabel('Title').fill(ticketTitle);
  const suggestions = page.getByRole('status', { name: 'Help articles' });
  await expect(suggestions.getByRole('link', { name: publicTitle })).toBeVisible();
  await expect(suggestions.getByRole('link', { name: internalTitle })).toHaveCount(0);
  await page.getByLabel('Description').fill('Since this morning, every key comes out twice.');
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page).toHaveURL(/\/tickets\/\d+$/);
  const ticketUrl = new URL(page.url()).pathname;
  await logOut(page);

  // 4. Support answers with a link to the article, picked from the editor's book button.
  await logIn(page, support.email, support.password);
  await page.goto(ticketUrl);
  await page.getByRole('button', { name: 'Link a help article' }).click();
  await page.getByRole('searchbox').fill(word);
  // In a public reply only the article the requester can read is offered.
  await expect(page.getByRole('button', { name: new RegExp(internalTitle) })).toHaveCount(0);
  await page.getByRole('button', { name: new RegExp(publicTitle) }).click();
  await expect(page.getByLabel('Comment', { exact: true })).toHaveValue(
    new RegExp(`^\\[${publicTitle}\\]\\(/help/\\d+\\)$`),
  );
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.getByRole('link', { name: publicTitle })).toBeVisible();

  // 5. The ticket list finds the ticket by a word only its description has.
  await page.goto(`/tickets?q=${word} morning`);
  await expect(page.getByRole('link', { name: ticketTitle })).toBeVisible();
});
