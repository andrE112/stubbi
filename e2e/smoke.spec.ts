import { expect, test } from '@playwright/test';
import { createAdmin, logIn, uniqueName } from './helpers.ts';

// Smoke test: the whole chain works (browser → frontend → /api proxy → backend → PostgreSQL).
// Since Step 3 the home page requires a login, so this test signs in first.
test('home page shows that the API and database are healthy', async ({ page, request }) => {
  await logIn(page, await createAdmin(request, uniqueName('Ada')));

  await expect(page).toHaveTitle(/Stubbi/);
  await expect(page.getByText('API healthy')).toBeVisible();
});

test('unknown pages show a not-found message', async ({ page }) => {
  await page.goto('/this-page-does-not-exist');

  await expect(page.getByText('Page not found')).toBeVisible();
});
