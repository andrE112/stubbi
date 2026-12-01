import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { stepAt, totpCode } from '../backend/src/lib/totp.ts';

// Helpers shared by the end-to-end tests: the demo accounts, logging in and out, a fresh
// requester (or Support user, or admin) per test, and changing a ticket's status through
// its dialog.
//
// Tests never change the demo accounts (admin@, support@, requester@stubbi.local), so
// they keep working for the author after a test run. Whatever a test changes belongs to
// an account of its own, "e2e-…@stubbi.local", which the teardown deletes again.
//
// Two-factor login (ADR-010): Support and Admin log in with a code. The helpers make the
// codes an authenticator app would show, with the backend's own lib/totp.ts. A code works
// only once, so tests use staff accounts of their own rather than the shared demo ones,
// and the helpers remember which 30-second steps they have used.

/** An account a test can log in with; `secret` when it uses two-factor login. */
export type E2EUser = {
  email: string;
  password: string;
  fullName?: string;
  /** The account's ID, for tickets created on their behalf (createTicket). */
  id?: number;
  /** The two-factor secret, when the account uses two-factor login. */
  secret?: string;
  /** Unused recovery codes, for a login while no new app code is free yet. */
  recoveryCodes?: string[];
};

/**
 * A name no other test is using at the same moment, e.g. "Sam k3x9q2": tests run in
 * parallel, and a name that two accounts share makes a list or a picker ambiguous.
 */
export function uniqueName(name: string): string {
  return `${name} ${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/** The demo staff accounts' two-factor secret, as the seed sets it (backend/prisma/seed.ts). */
export const DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

export const ADMIN: E2EUser = {
  email: 'admin@stubbi.local',
  password: 'Stubbi!Demo1',
  secret: DEMO_TOTP_SECRET,
};
export const SUPPORT: E2EUser = {
  email: 'support@stubbi.local',
  password: 'Stubbi!Demo1',
  secret: DEMO_TOTP_SECRET,
};
const NEW_PASSWORD = 'E2e!Requester1';

// The last 30-second step each account used a code for, in this test worker. Global setup
// logged the demo admin in once (E2E_ADMIN_STEP).
const usedSteps = new Map<string, number>();
if (process.env.E2E_ADMIN_STEP) usedSteps.set(ADMIN.email, Number(process.env.E2E_ADMIN_STEP));

/**
 * The next code an authenticator app would show for this account that hasn't been used:
 * the current step's, or the next step's if the current one is taken (the API accepts
 * 30 seconds either way). Waits when even that one is used.
 */
export async function nextCode(user: E2EUser): Promise<string> {
  if (!user.secret) throw new Error(`${user.email} has no two-factor secret.`);
  const last = usedSteps.get(user.email) ?? -1;
  let now = stepAt(Date.now());
  while (last + 1 > now + 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    now = stepAt(Date.now());
  }
  const step = Math.max(now, last + 1);
  usedSteps.set(user.email, step);
  return totpCode(user.secret, step);
}

/**
 * A code for the login page: the app's next code, or a recovery code when that code isn't
 * free yet (the account logged in during this 30-second step already), so no test waits.
 */
async function loginCode(user: E2EUser): Promise<string> {
  const last = usedSteps.get(user.email) ?? -1;
  const appCodeFree = last + 1 <= stepAt(Date.now()) + 1;
  if (!appCodeFree && user.recoveryCodes?.length) return user.recoveryCodes.shift()!;
  return nextCode(user);
}

/** The demo admin's access token, from the one login in global setup (e2e/global-setup.ts). */
function adminToken(): string {
  const token = process.env.E2E_ADMIN_TOKEN;
  if (!token) throw new Error('E2E_ADMIN_TOKEN is missing: global setup logs the admin in.');
  return token;
}

/** The Authorization header with the demo admin's token, for setting things up through the API. */
export function asAdmin(): { Authorization: string } {
  return { Authorization: `Bearer ${adminToken()}` };
}

/** Mailpit, the mail catcher of the dev stack and CI: its web API lists the emails it got. */
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

/**
 * The "choose your password" link of the newest email to this address (ADR-012), read
 * from Mailpit as the person would open it: `/set-password#token=…`. Waits a little for
 * the email to arrive.
 */
export async function passwordLinkFor(request: APIRequestContext, email: string) {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const search = await request.get(
          `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
        );
        const { messages } = (await search.json()) as { messages: { ID: string }[] };
        if (messages.length === 0) return undefined;
        // Newest first.
        const message = await request.get(`${MAILPIT}/api/v1/message/${messages[0]!.ID}`);
        const { Text } = (await message.json()) as { Text: string };
        link = /https?:\/\/\S+\/set-password#token=[A-Za-z0-9_-]+/.exec(Text)?.[0];
        return link;
      },
      { timeout: 10_000 },
    )
    .toBeTruthy();
  const url = new URL(link!);
  return { path: `${url.pathname}${url.hash}`, token: url.hash.slice('#token='.length) };
}

/** How many emails Mailpit got for this address so far. */
export async function emailCountFor(request: APIRequestContext, email: string) {
  const search = await request.get(
    `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
  );
  return ((await search.json()) as { messages: unknown[] }).messages.length;
}

/**
 * Creates a user through the API, as an admin would: a requester unless another role is
 * given (ADR-012: the person gets an email with a link to choose their password).
 */
export async function createUserThroughApi(
  request: APIRequestContext,
  fullName: string,
  role: 'REQUESTER' | 'SUPPORT' | 'ADMIN' = 'REQUESTER',
) {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1000)}@stubbi.local`;

  const created = await request.post('/api/users', {
    data: { email, fullName, role },
    headers: asAdmin(),
  });
  expect(created.status()).toBe(201);
  const { user, emailSent } = (await created.json()) as {
    user: { id: number };
    emailSent: boolean;
  };
  expect(emailSent).toBe(true);
  return { id: user.id, email };
}

/**
 * Creates a requester through the API and sets their password, so the browser test can
 * start straight away. (The forced first-login change has its own tests in auth.spec.ts
 * and admin.spec.ts.)
 */
export function createRequester(request: APIRequestContext, fullName: string) {
  return createReadyUser(request, fullName, 'REQUESTER');
}

/** Like createRequester(), but a Support user with two-factor login set up. */
export function createSupport(request: APIRequestContext, fullName: string) {
  return createReadyUser(request, fullName, 'SUPPORT');
}

/** Like createSupport(), but an admin: for tests that change things only admins may. */
export function createAdmin(request: APIRequestContext, fullName: string) {
  return createReadyUser(request, fullName, 'ADMIN');
}

async function createReadyUser(
  request: APIRequestContext,
  fullName: string,
  role: 'REQUESTER' | 'SUPPORT' | 'ADMIN',
): Promise<E2EUser> {
  const { id, email } = await createUserThroughApi(request, fullName, role);

  // The password, chosen with the emailed link (its own browser test is in auth.spec.ts).
  const { token } = await passwordLinkFor(request, email);
  const chosen = await request.post('/api/auth/password-token', {
    data: { token, newPassword: NEW_PASSWORD },
  });
  expect(chosen.status()).toBe(204);
  if (role === 'REQUESTER') return { id, email, password: NEW_PASSWORD, fullName };

  // Support and Admin set up two-factor login before anything else, here through the API
  // as the setup page would (its own test is two-factor.spec.ts).
  const userLogin = await request.post('/api/auth/login', {
    data: { email, password: NEW_PASSWORD },
  });
  expect(userLogin.ok()).toBe(true);
  const { accessToken } = (await userLogin.json()) as { accessToken: string };
  const headers = { Authorization: `Bearer ${accessToken}` };
  const setup = await request.post('/api/auth/two-factor/setup', {
    data: { password: NEW_PASSWORD },
    headers,
  });
  expect(setup.ok()).toBe(true);
  const { secret } = (await setup.json()) as { secret: string };
  const ready: E2EUser = { id, email, password: NEW_PASSWORD, secret, fullName };
  const enabled = await request.post('/api/auth/two-factor/enable', {
    data: { code: await nextCode(ready) },
    headers,
  });
  expect(enabled.ok()).toBe(true);
  ready.recoveryCodes = ((await enabled.json()) as { recoveryCodes: string[] }).recoveryCodes;
  return ready;
}

/** The category createTicket() uses, looked up once per test worker. */
let ticketCategoryId: number | undefined;

/**
 * Creates a ticket for a requester through the API, as Support would on their behalf, in the
 * first active category. Faster than the form, for tests that need tickets to work with.
 * Returns the ticket's page address, e.g. /tickets/42.
 */
export async function createTicket(
  request: APIRequestContext,
  requester: E2EUser,
  title: string,
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' = 'MEDIUM',
): Promise<string> {
  if (ticketCategoryId === undefined) {
    // Without ?includeInactive the list has only the active categories.
    const categories = await request.get('/api/categories', { headers: asAdmin() });
    expect(categories.ok()).toBe(true);
    const [category] = (await categories.json()) as { id: number }[];
    if (!category) throw new Error('No active category for the test ticket.');
    ticketCategoryId = category.id;
  }

  const created = await request.post('/api/tickets', {
    data: {
      title,
      description: 'Created by an end-to-end test.',
      categoryId: ticketCategoryId,
      priority,
      requesterId: requester.id,
    },
    headers: asAdmin(),
  });
  expect(created.status()).toBe(201);
  const ticket = (await created.json()) as { id: number };
  return `/tickets/${ticket.id}`;
}

/**
 * Logs in through the login page; with two-factor login, also types the code. If another
 * test used the same code a moment ago (only the shared demo accounts), it tries the next.
 */
export async function logIn(page: Page, user: E2EUser) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /log in/i }).click();

  if (user.secret) {
    await enterCode(page, user);
    return;
  }
  await expect(accountButton(page)).toBeVisible();
}

/** The account button at the top right (avatar, name, role); it shows once logged in. */
export function accountButton(page: Page) {
  return page.getByRole('button', { name: /^Account:/ });
}

/** Opens the profile page from the account menu. */
export async function openProfile(page: Page) {
  await accountButton(page).click();
  await page.getByRole('link', { name: 'Profile' }).click();
}

/**
 * The code step of the login page: types the account's next code. If another test used
 * the same code a moment ago (only the shared demo accounts), it tries the next one.
 */
export async function enterCode(page: Page, user: E2EUser) {
  const loggedIn = accountButton(page);
  const refused = page.getByText(/That code is not right/);
  for (let attempt = 1; attempt <= 3; attempt++) {
    // The field takes a recovery code too.
    await page.getByLabel('Code from your app').fill(await loginCode(user));
    await page.getByRole('button', { name: /log in/i }).click();
    await expect(loggedIn.or(refused)).toBeVisible();
    if (await loggedIn.isVisible()) return;
  }
  throw new Error(`${user.email}: no code was accepted.`);
}

/** Logs out through the account menu. */
export async function logOut(page: Page) {
  await accountButton(page).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Clicks a status button and confirms the dialog it opens, with an optional comment. */
export async function changeStatus(page: Page, button: string, comment?: string) {
  await page
    .getByRole('group', { name: 'Ticket actions' })
    .getByRole('button', { name: button })
    .click();
  const dialog = page.getByRole('dialog');
  if (comment) await dialog.getByLabel(/^Comment/).fill(comment);
  await dialog.getByRole('button', { name: button }).click();
  await expect(dialog).toBeHidden();
}
