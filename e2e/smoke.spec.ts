import { expect, test } from '@playwright/test';

// Smoke test: the whole chain works (browser → frontend → /api proxy → backend → PostgreSQL).
test('home page shows that the API and database are healthy', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/Stubbi/);
  await expect(page.getByText('API healthy')).toBeVisible();
});

test('unknown pages show a not-found message', async ({ page }) => {
  await page.goto('/this-page-does-not-exist');

  await expect(page.getByText('Page not found')).toBeVisible();
});
