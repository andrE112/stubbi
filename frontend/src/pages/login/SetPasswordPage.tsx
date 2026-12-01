import { useRef, useState } from 'react';
import { Form, Link, useActionData, useLocation, useNavigation } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { setPasswordRequestSchema } from '@stubbi/shared';
import { setPasswordWithLink } from '../../api/auth.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { PasswordField } from '../../components/PasswordField/PasswordField.tsx';
import { PASSWORD_RULES_TEXT } from '../change-password/ChangePasswordPage.tsx';
import { LoginFrame } from './LoginPage.tsx';
import styles from './LoginPage.module.scss';

type SetPasswordActionData =
  { done: true } | { done: false; generalError: string | null; fieldErrors: FieldErrors };

/**
 * Chooses a password with an emailed link (ADR-012): a new account's first password, or
 * a new one after a reset or "Forgot your password?". The token comes from the link (after
 * "#", see below) in a hidden field.
 */
export async function setPasswordAction({
  request,
}: ActionFunctionArgs): Promise<SetPasswordActionData> {
  const formData = await request.formData();
  const newPassword = String(formData.get('newPassword') ?? '');
  if (newPassword !== String(formData.get('repeatPassword') ?? '')) {
    return {
      done: false,
      generalError: null,
      fieldErrors: { repeatPassword: 'Passwords do not match.' },
    };
  }
  const parsed = setPasswordRequestSchema.safeParse({
    token: String(formData.get('token') ?? ''),
    newPassword,
  });
  if (!parsed.success) {
    const fieldErrors = toFieldErrors(zodIssuesToDetails(parsed.error.issues));
    // A broken link has no field to show its message at.
    return { done: false, generalError: fieldErrors.token ?? null, fieldErrors };
  }
  try {
    await setPasswordWithLink(parsed.data);
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return {
        done: false,
        generalError: error.message,
        fieldErrors: toFieldErrors(error.details),
      };
    }
    throw error;
  }
  return { done: true };
}

/**
 * The page an emailed link opens: `/set-password#token=…`. The token is after "#", so the
 * browser never sends it to the server's logs or to another site (ADR-012); the page reads
 * it from the address and posts it with the new password.
 */
export function SetPasswordPage() {
  const actionData = useActionData<typeof setPasswordAction>();
  const submitting = useNavigation().state === 'submitting';
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, actionData && !actionData.done ? actionData.fieldErrors : undefined);
  // The token as the link brought it. Kept from the first visit: sending the form
  // reloads this page's address without the "#…" part.
  const hash = useLocation().hash;
  const [token] = useState(() => new URLSearchParams(hash.slice(1)).get('token') ?? '');

  if (actionData?.done) {
    return (
      <LoginFrame>
        <h1 className={styles.heading}>Password saved</h1>
        <p className={styles.hint} role="status">
          Your new password is set, and you were logged out everywhere. Log in with it now; if you
          use two-factor login, you'll be asked for your code as usual.
        </p>
        <Link to="/login">Log in</Link>
      </LoginFrame>
    );
  }

  if (!token) {
    return (
      <LoginFrame>
        <h1 className={styles.heading}>Choose your password</h1>
        <FormError>
          This link is incomplete. Open the link from the email again, or ask for a new one.
        </FormError>
        <Link to="/forgot-password">Ask for a new link</Link>
      </LoginFrame>
    );
  }

  return (
    <LoginFrame>
      <h1 className={styles.heading}>Choose your password</h1>
      <p className={styles.hint}>{PASSWORD_RULES_TEXT}</p>
      <Form method="post" ref={formRef} className={styles.form} noValidate>
        {actionData?.generalError && <FormError>{actionData.generalError}</FormError>}
        <input type="hidden" name="token" value={token} />
        <PasswordField
          id="newPassword"
          name="newPassword"
          label="New password"
          autoComplete="new-password"
          error={actionData?.fieldErrors.newPassword}
        />
        <PasswordField
          id="repeatPassword"
          name="repeatPassword"
          label="Repeat new password"
          autoComplete="new-password"
          error={actionData?.fieldErrors.repeatPassword}
        />
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Saving…' : 'Save password'}
        </Button>
      </Form>
      <Link to="/forgot-password">Ask for a new link</Link>
    </LoginFrame>
  );
}
