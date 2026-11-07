import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// End-to-end test for dark mode (F-20): the theme follows the computer's setting until
// someone clicks the sun/moon button in the header; the choice is kept in the browser, so
// it is there again after a reload, already on the login page.

// The page's background colour, as the browser actually draws it.
function pageBackground(page: Page) {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

test.describe('with the computer set to light', () => {
  test.use({ colorScheme: 'light' });

  test('the moon turns the page dark, and it stays dark after a reload', async ({ page }) => {
    await page.goto('/login');
    const light = await pageBackground(page);

    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const dark = await pageBackground(page);
    expect(dark).not.toBe(light);

    await page.reload();
    await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
    expect(await pageBackground(page)).toBe(dark);
  });
});

test.describe('with the computer set to dark', () => {
  test.use({ colorScheme: 'dark' });

  test('the page follows it until the sun turns it light', async ({ page }) => {
    await page.goto('/login');
    const systemDark = await pageBackground(page);

    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await pageBackground(page)).not.toBe(systemDark);

    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    expect(await pageBackground(page)).toBe(systemDark);
  });
});
