import { useRef } from 'react';
import { Form, Link, useActionData, useNavigation } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { forgotPasswordRequestSchema } from '@stubbi/shared';
import { requestPasswordLink } from '../../api/auth.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { redirectIfAuthenticated } from '../../auth/guards.ts';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { LoginFrame } from './LoginPage.tsx';
import styles from './LoginPage.module.scss';

// Someone who is logged in already has no use for this page.
export async function forgotPasswordLoader(): Promise<null> {
  await redirectIfAuthenticated();
  return null;
}

type ForgotPasswordActionData =
  { sent: true } | { sent: false; generalError: string | null; fieldErrors: FieldErrors };

/**
 * Asks for a "choose a new password" link by email (ADR-012). The API answers the same
 * whether or not the email belongs to an account, and so does this page: nobody can find
 * out here which emails have accounts.
 */
export async function forgotPasswordAction({
  request,
}: ActionFunctionArgs): Promise<ForgotPasswordActionData> {
  const formData = await request.formData();
  const parsed = forgotPasswordRequestSchema.safeParse({ email: formData.get('email') ?? '' });
  if (!parsed.success) {
    return {
      sent: false,
      generalError: null,
      fieldErrors: toFieldErrors(zodIssuesToDetails(parsed.error.issues)),
    };
  }
  try {
    await requestPasswordLink(parsed.data);
  } catch (error) {
    // E.g. too many requests: the API's message says what to do.
    if (error instanceof ApiRequestError) {
      return { sent: false, generalError: error.message, fieldErrors: {} };
    }
    throw error;
  }
  return { sent: true };
}

/** "Forgot your password?" from the login page (ADR-012). */
export function ForgotPasswordPage() {
  const actionData = useActionData<typeof forgotPasswordAction>();
  const submitting = useNavigation().state === 'submitting';
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, actionData && !actionData.sent ? actionData.fieldErrors : undefined);

  if (actionData?.sent) {
    return (
      <LoginFrame>
        <h1 className={styles.heading}>Check your email</h1>
        <p className={styles.hint} role="status">
          If an account exists for this email, we sent it a link to choose a new password. It works
          for one hour. Your current password keeps working until you choose a new one.
        </p>
        <Link to="/login">Back to the login</Link>
      </LoginFrame>
    );
  }

  return (
    <LoginFrame>
      <h1 className={styles.heading}>Forgot your password?</h1>
      <p className={styles.hint}>
        Type the email you log in with. We'll send you a link to choose a new password.
      </p>
      <Form method="post" ref={formRef} className={styles.form} noValidate>
        {actionData?.generalError && <FormError>{actionData.generalError}</FormError>}
        <TextField
          id="email"
          name="email"
          label="Email"
          type="email"
          autoComplete="username"
          error={actionData?.fieldErrors.email}
        />
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Sending…' : 'Send link'}
        </Button>
      </Form>
      <Link to="/login">Back to the login</Link>
    </LoginFrame>
  );
}
