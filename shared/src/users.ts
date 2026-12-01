import { z } from 'zod';
import { defineSort, sortQueryFields } from './sorting.ts';
import { emailSchema } from './auth.ts';
import { roleSchema } from './enums.ts';

// Request and response shapes for /api/users, the admin's account management (F-04).
// Accounts hold a name, an email, a role and whether they are active: nothing else.

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Enter the full name.')
  .max(100, 'The name may be at most 100 characters long.')
  // `\p{Cc}` matches control characters (tabs, line breaks, the NUL byte). They are
  // invisible, and PostgreSQL refuses the NUL byte outright, which would otherwise
  // surface as an unexplained error instead of a message about the field.
  .refine((name) => !/\p{Cc}/u.test(name), 'The name contains characters that are not allowed.');

/** A user as an admin sees them in lists and detail views. */
export const userSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  fullName: z.string(),
  role: roleSchema,
  isActive: z.boolean(),
  mustChangePassword: z.boolean(),
  /** Two-factor login is on (ADR-010): an admin may reset it (lost phone). */
  twoFactorEnabled: z.boolean(),
  createdAt: z.string(),
});
export type User = z.infer<typeof userSchema>;

/**
 * A user in the admin's list (F-27): the account plus whether the person is using the app
 * right now. Only GET /api/users sends these two fields.
 */
export const userListItemSchema = userSchema.extend({
  /** The app is open in one of their browser tabs right now (a live stream is open). */
  isOnline: z.boolean(),
  /**
   * About when they last used the app: their newest login or session refresh (a session
   * refreshes itself about every 10 minutes while the app is open). Null if never.
   */
  lastActiveAt: z.string().nullable(),
});
export type UserListItem = z.infer<typeof userListItemSchema>;

export const createUserRequestSchema = z.object({
  email: emailSchema,
  fullName: fullNameSchema,
  role: roleSchema,
});
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

/**
 * Every field is optional: an admin sends only what they are changing.
 * `.refine` rejects an empty body, which would otherwise look like a successful
 * update that changed nothing.
 */
export const updateUserRequestSchema = z
  .object({
    email: emailSchema.optional(),
    fullName: fullNameSchema.optional(),
    role: roleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Change at least one field.',
  });
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;

/**
 * Returned when an admin creates an account (ADR-012): the account, and whether the email
 * with the person's "set your password" link went out. If it didn't, the admin can send a
 * new link with *Reset password*. No password is ever sent to the admin.
 */
export const createUserResponseSchema = z.object({
  user: userSchema,
  emailSent: z.boolean(),
});
export type CreateUserResponse = z.infer<typeof createUserResponseSchema>;

/**
 * A user as a choice in a dropdown, e.g. "assign to" or "create on behalf of".
 * Only what the dropdown shows: no email, no account status.
 */
export const userOptionSchema = z.object({
  id: z.number().int().positive(),
  fullName: z.string(),
  role: roleSchema,
});
export type UserOption = z.infer<typeof userOptionSchema>;

/**
 * The columns the user list may be sorted by (shared/src/sorting.ts). `name` is the full
 * name, `status` puts active accounts first when ascending. By name, A to Z, by default.
 */
export const USER_SORT = defineSort(['name', 'email', 'role', 'status', 'createdAt'], {
  sort: 'name',
  order: 'asc',
});
export type UserSortField = (typeof USER_SORT.fields)[number];

/** Filters and order for the user list: `?q=ada&role=ADMIN&isActive=true&sort=email&order=desc`. */
export const userListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: roleSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  ...sortQueryFields(USER_SORT),
});
export type UserListQuery = z.infer<typeof userListQuerySchema>;
