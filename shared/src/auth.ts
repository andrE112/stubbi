import { z } from 'zod';
import { roleSchema } from './enums.ts';
import type { Role } from './enums.ts';

// Request and response shapes for /api/auth (ADR-006, docs/api-conventions.md §5).
// The backend validates incoming requests with these, and the frontend uses the same
// rules for its forms, so both sides always agree.

/**
 * Rules for every new password (docs/vision-and-features.md §3).
 * The upper limit keeps someone from sending a huge string that is expensive to hash.
 */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password must be at most 128 characters long.')
  .regex(/[A-Z]/, 'Password must contain an upper-case letter.')
  .regex(/[a-z]/, 'Password must contain a lower-case letter.')
  .regex(/[0-9]/, 'Password must contain a digit.')
  .regex(/[^A-Za-z0-9]/, 'Password must contain a special character.');

/**
 * Email addresses are trimmed and lower-cased before they are checked, so logins
 * are not case-sensitive. (The trim/lower-case has to happen before the email check,
 * which is why it is written as `.pipe()`.)
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(255));

export const loginRequestSchema = z.object({
  email: emailSchema,
  // No password rules here: an existing password only has to match, not pass today's rules.
  password: z.string().min(1, 'Enter your password.'),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.'),
  newPassword: passwordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

/** "Forgot your password?" on the login page (ADR-012): just the email address. */
export const forgotPasswordRequestSchema = z.object({ email: emailSchema });
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;

/**
 * Choosing a password with an emailed link (ADR-012): the token from the link and the new
 * password. A token is 43 characters (32 random bytes in base64url); anything far from
 * that is refused before it reaches the database.
 */
export const setPasswordRequestSchema = z.object({
  token: z.string().min(20, 'This link is not valid.').max(200, 'This link is not valid.'),
  newPassword: passwordSchema,
});
export type SetPasswordRequest = z.infer<typeof setPasswordRequestSchema>;

/** The parts of a user account that may be sent to the browser. Never the password hash. */
export const publicUserSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  fullName: z.string(),
  role: roleSchema,
  mustChangePassword: z.boolean(),
  /** Two-factor login is on for this account (ADR-010). */
  twoFactorEnabled: z.boolean(),
  /** A Support or Admin account without two-factor login: it must be set up first. */
  mustSetUpTwoFactor: z.boolean(),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

/** Returned by login, refresh and password change. */
export const authResponseSchema = z.object({
  /** JWT access token, valid for a few minutes, kept in memory by the browser. */
  accessToken: z.string().min(1),
  user: publicUserSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

// ---------------------------------------------------------------------------
// Two-factor login (ADR-010)
// ---------------------------------------------------------------------------

/** Support and Admin can read every ticket and internal note: for them it is required. */
export function twoFactorRequiredFor(role: Role): boolean {
  return role === 'SUPPORT' || role === 'ADMIN';
}

/** How many recovery codes a person gets at a time. */
export const RECOVERY_CODE_COUNT = 10;

/**
 * POST /api/auth/login when the account uses two-factor login: no tokens yet, only a
 * challenge cookie for the code step (POST /api/auth/login/code).
 */
export const twoFactorChallengeSchema = z.object({ twoFactorRequired: z.literal(true) });

/** What POST /api/auth/login answers: signed in, or "now the code". */
export const loginResponseSchema = z.union([authResponseSchema, twoFactorChallengeSchema]);
export type LoginResponse = z.infer<typeof loginResponseSchema>;

/**
 * A code as typed: the 6 digits from the app, or a recovery code ("ABCDE-FGHIJ").
 * Spaces and dashes are dropped and letters made upper case before it is checked.
 */
export const twoFactorCodeSchema = z
  .string()
  .transform((code) => code.replace(/[\s-]/g, '').toUpperCase())
  .pipe(
    z
      .string()
      .min(1, 'Enter the code.')
      .regex(
        /^(\d{6}|[A-Z2-7]{10})$/,
        'Enter the 6-digit code from your app, or one of your recovery codes.',
      ),
  );

export const loginCodeRequestSchema = z.object({ code: twoFactorCodeSchema });
export type LoginCodeRequest = z.infer<typeof loginCodeRequestSchema>;

/** POST /api/auth/two-factor/setup: the password again, before a new secret is made. */
export const twoFactorSetupRequestSchema = z.object({
  password: z.string().min(1, 'Enter your password.'),
});
export type TwoFactorSetupRequest = z.infer<typeof twoFactorSetupRequestSchema>;

/** The new secret: as text to type into the app, and as the link the QR code holds. */
export const twoFactorSetupSchema = z.object({
  secret: z.string(),
  otpauthUri: z.string(),
});
export type TwoFactorSetup = z.infer<typeof twoFactorSetupSchema>;

/** POST /api/auth/two-factor/enable: the first code from the app proves the setup works. */
export const enableTwoFactorRequestSchema = z.object({ code: twoFactorCodeSchema });
export type EnableTwoFactorRequest = z.infer<typeof enableTwoFactorRequestSchema>;

/** The recovery codes, shown once (after enabling, or when new ones are made). */
export const recoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) });
export type RecoveryCodes = z.infer<typeof recoveryCodesSchema>;

/** Turning it off, or new recovery codes: the password and a current code. */
export const passwordAndCodeRequestSchema = z.object({
  password: z.string().min(1, 'Enter your password.'),
  code: twoFactorCodeSchema,
});
export type PasswordAndCodeRequest = z.infer<typeof passwordAndCodeRequestSchema>;

/** GET /api/auth/two-factor: the profile page's view of it. */
export const twoFactorStatusSchema = z.object({
  enabled: z.boolean(),
  /** Support and Admin can't turn it off. */
  required: z.boolean(),
  enabledAt: z.string().nullable(),
  recoveryCodesLeft: z.number().int().nonnegative(),
});
export type TwoFactorStatus = z.infer<typeof twoFactorStatusSchema>;
