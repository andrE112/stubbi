import type { ActionFunctionArgs } from 'react-router';
import { createUserRequestSchema, updateUserRequestSchema } from '@stubbi/shared';
import {
  createUser,
  endUserSessions,
  resetUserPassword,
  resetUserTwoFactor,
  updateUser,
} from '../../../api/users.ts';
import { ApiRequestError } from '../../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../../api/formErrors.ts';
import type { FieldErrors } from '../../../api/formErrors.ts';

/** What the users page's action hands back to whichever form sent the request. */
export type UsersActionResult = {
  ok: boolean;
  /** A message for the whole form, e.g. "A user with this email already exists." */
  generalError: string | null;
  /** Messages for single fields, by field name: { email: "Enter a valid email address." } */
  fieldErrors: FieldErrors;
  /**
   * Set after creating a user or resetting a password. The API shows this password
   * only once, so the page shows it once too and keeps it nowhere else.
   */
  temporaryPassword: { fullName: string; email: string; password: string } | null;
};

function success(
  temporaryPassword: UsersActionResult['temporaryPassword'] = null,
): UsersActionResult {
  return { ok: true, generalError: null, fieldErrors: {}, temporaryPassword };
}

function failure(generalError: string | null, fieldErrors: FieldErrors = {}): UsersActionResult {
  return { ok: false, generalError, fieldErrors, temporaryPassword: null };
}

// Reads one text field from the submitted form (a missing field becomes '').
function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '');
}

/**
 * The action of the users page. Every button and form on that page posts here, and a
 * hidden `intent` field says which one: 'create', 'update', 'set-active',
 * 'reset-password', 'reset-two-factor' or 'end-sessions'. (React Router allows only one action per route, hence the switch.)
 */
export async function usersAction({ request }: ActionFunctionArgs): Promise<UsersActionResult> {
  const formData = await request.formData();
  const intent = text(formData, 'intent');
  const id = Number(text(formData, 'id'));

  try {
    switch (intent) {
      case 'create': {
        // The same schema the API uses, so the rules can never disagree.
        const parsed = createUserRequestSchema.safeParse({
          email: text(formData, 'email'),
          fullName: text(formData, 'fullName'),
          role: text(formData, 'role'),
        });
        if (!parsed.success) {
          return failure(null, toFieldErrors(zodIssuesToDetails(parsed.error.issues)));
        }
        const created = await createUser(parsed.data);
        return success({
          fullName: created.user.fullName,
          email: created.user.email,
          password: created.temporaryPassword,
        });
      }

      case 'update': {
        const parsed = updateUserRequestSchema.safeParse({
          email: text(formData, 'email'),
          fullName: text(formData, 'fullName'),
          role: text(formData, 'role'),
        });
        if (!parsed.success) {
          return failure(null, toFieldErrors(zodIssuesToDetails(parsed.error.issues)));
        }
        await updateUser(id, parsed.data);
        return success();
      }

      case 'set-active': {
        // Deactivating keeps the account and its ticket history; the person just can't log in.
        await updateUser(id, { isActive: text(formData, 'isActive') === 'true' });
        return success();
      }

      case 'reset-two-factor': {
        // Lost phone (ADR-010): their two-factor login is switched off.
        await resetUserTwoFactor(id);
        return success();
      }

      case 'end-sessions': {
        // Logged out everywhere (F-27); nothing else about the account changes.
        await endUserSessions(id);
        return success();
      }

      case 'reset-password': {
        const reset = await resetUserPassword(id);
        return success({
          fullName: reset.user.fullName,
          email: reset.user.email,
          password: reset.temporaryPassword,
        });
      }

      default:
        return failure('This action is not known.');
    }
  } catch (error) {
    // The API refused (duplicate email, refused self-lockout, ...): show its message
    // in the form. Anything else is a real bug or an outage, left to the error page.
    if (error instanceof ApiRequestError) {
      return failure(error.message, toFieldErrors(error.details));
    }
    throw error;
  }
}
