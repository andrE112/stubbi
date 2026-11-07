import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// End-to-end test for dark mode (F-20): the theme follows the computer's setting until
// someone picks Light or Dark in the header; the choice is kept in the browser, so it is
// there again after a reload, already on the login page.

// The page's background colour, as the browser actually draws it.
function pageBackground(page: Page) {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

test.describe('with the computer set to light', () => {
  test.use({ colorScheme: 'light' });

  test('Dark in the header turns the page dark, and stays after a reload', async ({ page }) => {
    await page.goto('/login');
    const theme = page.getByRole('combobox', { name: 'Theme' });
    await expect(theme).toHaveValue('system');
    const light = await pageBackground(page);

    await theme.selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const dark = await pageBackground(page);
    expect(dark).not.toBe(light);

    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Theme' })).toHaveValue('dark');
    expect(await pageBackground(page)).toBe(dark);
  });
});

test.describe('with the computer set to dark', () => {
  test.use({ colorScheme: 'dark' });

  test('System follows it, and Light overrides it', async ({ page }) => {
    await page.goto('/login');
    const systemDark = await pageBackground(page);

    await page.getByRole('combobox', { name: 'Theme' }).selectOption('light');
    expect(await pageBackground(page)).not.toBe(systemDark);

    await page.getByRole('combobox', { name: 'Theme' }).selectOption('system');
    expect(await pageBackground(page)).toBe(systemDark);
  });
});
