import { recoveryCodesSchema, twoFactorSetupSchema, twoFactorStatusSchema } from '@stubbi/shared';
import type { RecoveryCodes, TwoFactorSetup, TwoFactorStatus } from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around /api/auth/two-factor: the person's own two-factor login (ADR-010).
// The code step of the login itself is in auth.ts (loginWithCode).

function sendJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/** GET /api/auth/two-factor: on or off, required or not, recovery codes left. */
export function getTwoFactorStatus(): Promise<TwoFactorStatus> {
  return apiFetch('/auth/two-factor', twoFactorStatusSchema);
}

/** POST /api/auth/two-factor/setup: a new secret for the app (not active yet). */
export function startTwoFactorSetup(password: string): Promise<TwoFactorSetup> {
  return apiFetch('/auth/two-factor/setup', twoFactorSetupSchema, sendJson({ password }));
}

/** POST /api/auth/two-factor/enable: the first code switches it on; the recovery codes come back once. */
export function enableTwoFactor(code: string): Promise<RecoveryCodes> {
  return apiFetch('/auth/two-factor/enable', recoveryCodesSchema, sendJson({ code }));
}

/** POST /api/auth/two-factor/disable (requesters only). */
export function disableTwoFactor(password: string, code: string): Promise<void> {
  return apiFetch<void>(
    '/auth/two-factor/disable',
    { parse: () => undefined },
    sendJson({ password, code }),
  );
}

/** POST /api/auth/two-factor/recovery-codes: new codes, the old ones stop working. */
export function renewRecoveryCodes(password: string, code: string): Promise<RecoveryCodes> {
  return apiFetch(
    '/auth/two-factor/recovery-codes',
    recoveryCodesSchema,
    sendJson({ password, code }),
  );
}
