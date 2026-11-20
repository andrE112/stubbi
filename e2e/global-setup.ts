import { execFileSync } from 'node:child_process';
import type { FullConfig } from '@playwright/test';
import { stepAt, totpCode } from '../backend/src/lib/totp.ts';
import { ADMIN, DEMO_TOTP_SECRET } from './helpers.ts';

// Runs once before the end-to-end suite, after Playwright has started the dev servers:
//   1. Makes sure the demo accounts exist in the state the seed script describes (password
//      Stubbi!Demo1, two-factor login with the documented secret, no code used yet),
//      because the tests log in with them. The tests themselves never change them; a test
//      that changes a password uses an account of its own.
//   2. Logs the demo admin in once, with a code, and hands the access token to the tests
//      (E2E_ADMIN_TOKEN): they create their accounts with it. One login for the whole run,
//      because each two-factor code works only once (ADR-010).
export default async function globalSetup(config: FullConfig) {
  execFileSync('npm', ['run', 'db:seed', '-w', '@stubbi/backend'], {
    stdio: 'inherit',
    // npm is a shell script on Windows, so it needs a shell to start.
    shell: true,
  });

  const baseURL = config.projects[0]!.use.baseURL!;
  const login = await fetch(`${baseURL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
  });
  const challenge = login.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('stubbi_login_challenge='))
    ?.split(';')[0];
  if (!login.ok || !challenge)
    throw new Error(`The demo admin could not log in (${login.status}).`);

  // The seed cleared the last used step, so the current code is free.
  const step = stepAt(Date.now());
  const withCode = await fetch(`${baseURL}/api/auth/login/code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: challenge },
    body: JSON.stringify({ code: totpCode(DEMO_TOTP_SECRET, step) }),
  });
  if (!withCode.ok) throw new Error(`The demo admin's code was refused (${withCode.status}).`);
  const { accessToken } = (await withCode.json()) as { accessToken: string };

  // Environment variables set here reach every test worker.
  process.env.E2E_ADMIN_TOKEN = accessToken;
  process.env.E2E_ADMIN_STEP = String(step);
}
