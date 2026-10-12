import { z } from 'zod';
import { roleSchema } from './enums.ts';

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

/** The parts of a user account that may be sent to the browser. Never the password hash. */
export const publicUserSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  fullName: z.string(),
  role: roleSchema,
  mustChangePassword: z.boolean(),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

/** Returned by login, refresh and password change. */
export const authResponseSchema = z.object({
  /** JWT access token, valid for a few minutes, kept in memory by the browser. */
  accessToken: z.string().min(1),
  user: publicUserSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;
