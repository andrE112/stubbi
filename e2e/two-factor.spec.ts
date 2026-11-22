import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  createAdmin,
  createRequester,
  createSupport,
  createUserWithTemporaryPassword,
  enterCode,
  logIn,
  logOut,
  nextCode,
  uniqueName,
} from './helpers.ts';
import type { E2EUser } from './helpers.ts';

// End-to-end tests for two-factor login (ADR-010): a new Support account must set it up
// before anything else and can log in with a recovery code; an admin resets it after a
// lost phone; a requester turns it on and off on the profile page. The codes are made with
// the backend's own lib/totp.ts, from the key the setup page shows.

/** On the setup page: password, the key shown under the QR code, the first code. */
async function setUpTwoFactor(
  page: Page,
  user: E2EUser,
): Promise<{ secret: string; codes: string[] }> {
  await page.getByLabel('Your password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  const secret = (await page.locator('main code').innerText()).replace(/\s/g, '');
  user.secret = secret;
  await page.getByLabel('The 6-digit code your app shows').fill(await nextCode(user));
  await page.getByRole('button', { name: 'Turn on two-factor login' }).click();
  const list = page.getByRole('list', { name: 'Recovery codes' });
  await expect(list.getByRole('listitem')).toHaveCount(10);
  const codes = await list.getByRole('listitem').allInnerTexts();
  return { secret, codes };
}

test('a new Support account sets up two-factor login first, and can use a recovery code', async ({
  page,
  request,
}) => {
  const { email, temporaryPassword } = await createUserWithTemporaryPassword(
    request,
    'Tara Twofactor',
    'SUPPORT',
  );
  const user: E2EUser = { email, password: 'Two!Factor9' };

  // 1. First login: a new password, then the setup page, before any other page.
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(temporaryPassword);
  await page.getByRole('button', { name: /log in/i }).click();
  await page.getByLabel('Current password', { exact: true }).fill(temporaryPassword);
  await page.getByLabel('New password', { exact: true }).fill(user.password);
  await page.getByLabel('Repeat new password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /change password|save/i }).click();
  await expect(page).toHaveURL(/\/two-factor\/setup$/);
  await page.goto('/tickets');
  await expect(page).toHaveURL(/\/two-factor\/setup$/);

  const { codes } = await setUpTwoFactor(page, user);
  await page.getByRole('link', { name: 'I have saved the codes. Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await logOut(page);

  // 2. Without the phone: a recovery code, typed in lower case.
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /log in/i }).click();
  await page.getByRole('button', { name: "I don't have my phone: use a recovery code" }).click();
  await page.getByLabel('Recovery code').fill(codes[0]!.toLowerCase());
  await page.getByRole('button', { name: /log in/i }).click();
  await expect(page.getByRole('button', { name: /log out/i })).toBeVisible();

  // The profile says one code is used up.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Profile' })
    .click();
  const section = page.getByRole('region', { name: 'Two-factor login' });
  await expect(section).toContainText('9 recovery codes are left.');
  // Support can't turn it off.
  await expect(section.getByRole('button', { name: 'Turn off' })).toHaveCount(0);
  await logOut(page);

  // 3. With the app's code, as every day.
  await logIn(page, user);
});

test('an admin resets the two-factor login of someone who lost their phone', async ({
  page,
  request,
}) => {
  const admin = await createAdmin(request, uniqueName('Ada'));
  const support = await createSupport(request, `Lou Lostphone ${Date.now()}`);

  await logIn(page, admin);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users' }).click();
  await page.getByLabel('Search').fill(support.email);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  const row = page.getByRole('row', { name: new RegExp(support.email) });
  await expect(row.getByRole('cell', { name: 'On', exact: true })).toBeVisible();

  await row.getByRole('button', { name: /^Reset two-factor login of/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Reset two-factor login' });
  await dialog.getByRole('button', { name: 'Reset two-factor login' }).click();
  await expect(row.getByRole('cell', { name: 'Off', exact: true })).toBeVisible();
  await logOut(page);

  // At the next login Lou is asked to set it up again.
  await page.getByLabel('Email').fill(support.email);
  await page.getByLabel('Password', { exact: true }).fill(support.password);
  await page.getByRole('button', { name: /log in/i }).click();
  await expect(page).toHaveURL(/\/two-factor\/setup$/);
});

test('a requester turns two-factor login on and off on the profile page', async ({
  page,
  request,
}) => {
  const requester = await createRequester(request, 'Rory Optional');
  await logIn(page, requester);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Profile' })
    .click();
  const section = page.getByRole('region', { name: 'Two-factor login' });
  await expect(section).toContainText('Off.');
  await section.getByRole('link', { name: 'Turn on two-factor login' }).click();

  const { codes } = await setUpTwoFactor(page, requester);
  await page.getByRole('link', { name: 'I have saved the codes. Continue' }).click();
  await expect(section).toContainText('10 recovery codes are left.');

  // The next login asks for the code.
  await logOut(page);
  await page.getByLabel('Email').fill(requester.email);
  await page.getByLabel('Password', { exact: true }).fill(requester.password);
  await page.getByRole('button', { name: /log in/i }).click();
  await enterCode(page, requester);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Profile' })
    .click();
  await section.getByRole('button', { name: 'Turn off' }).click();
  const dialog = page.getByRole('dialog', { name: 'Turn off two-factor login' });
  await dialog.getByLabel('Your password', { exact: true }).fill(requester.password);
  // A recovery code works here too (and needs no new code from the app).
  await dialog.getByLabel('Code from your app').fill(codes[0]!);
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await expect(section).toContainText('Off.');
});
