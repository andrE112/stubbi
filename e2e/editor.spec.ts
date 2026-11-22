import { expect, test } from '@playwright/test';
import { createSupport, logIn, uniqueName } from './helpers.ts';

// End-to-end test for the Markdown editor's keyboard shortcuts. Undo and redo are the
// browser's own, so only a real browser can show that formatting keeps them working.
test('formatting shortcuts can be undone and redone', async ({ page, request }) => {
  const support = await createSupport(request, uniqueName('Sam'));
  await logIn(page, support);
  await page.goto('/tickets/new');

  const description = page.getByLabel('Description');
  await description.fill('It is broken');
  // Select "broken".
  await description.evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(6, 12));

  // ControlOrMeta is Ctrl on Windows and Linux, Cmd on a Mac.
  await description.press('ControlOrMeta+b');
  await expect(description).toHaveValue('It is **broken**');

  await description.press('ControlOrMeta+z');
  await expect(description).toHaveValue('It is broken');

  await description.press('ControlOrMeta+Shift+z');
  await expect(description).toHaveValue('It is **broken**');
});
