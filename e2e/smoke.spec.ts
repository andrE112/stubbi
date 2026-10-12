import { expect, test } from '@playwright/test';

// Smoke test: the whole chain works (browser → frontend → /api proxy → backend → PostgreSQL).
// Since Step 3 the home page requires a login, so this test signs in first.
test('home page shows that the API and database are healthy', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@stubbi.local');
  await page.getByLabel('Password', { exact: true }).fill('Stubbi!Demo1');
  await page.getByRole('button', { name: /log in/i }).click();

  await expect(page).toHaveTitle(/Stubbi/);
  await expect(page.getByText('API healthy')).toBeVisible();
});

test('unknown pages show a not-found message', async ({ page }) => {
  await page.goto('/this-page-does-not-exist');

  await expect(page.getByText('Page not found')).toBeVisible();
});
