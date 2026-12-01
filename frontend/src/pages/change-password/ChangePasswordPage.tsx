import { useRef } from 'react';
import { Form, redirect, useActionData, useLoaderData, useNavigation } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { changePasswordRequestSchema } from '@stubbi/shared';
import type { PublicUser } from '@stubbi/shared';
import { changePassword } from '../../api/auth.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { requireUser } from '../../auth/guards.ts';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { PasswordField } from '../../components/PasswordField/PasswordField.tsx';
import styles from './ChangePasswordPage.module.scss';

// Explained in plain words instead of just listing the regex rules (shared/src/auth.ts
// `passwordSchema`), so a user without a technical background understands what to type.
export const PASSWORD_RULES_TEXT =
  'Your new password must be at least 8 characters long and include an upper-case letter, ' +
  'a lower-case letter, a digit and a special character.';

export async function changePasswordLoader({ request }: LoaderFunctionArgs): Promise<PublicUser> {
  return requireUser(request);
}

type ChangePasswordActionData = {
  generalError: string | null;
  fieldErrors: FieldErrors;
};

export async function changePasswordAction({
  request,
}: ActionFunctionArgs): Promise<ChangePasswordActionData | Response> {
  const formData = await request.formData();
  const currentPassword = String(formData.get('currentPassword') ?? '');
  const newPassword = String(formData.get('newPassword') ?? '');
  const repeatPassword = String(formData.get('repeatPassword') ?? '');

  // Checked in the browser before the repeat field is even sent to the API.
  if (newPassword !== repeatPassword) {
    return { generalError: null, fieldErrors: { repeatPassword: 'Passwords do not match.' } };
  }

  // Same schema the backend uses for the new password's rules (length, upper/lower
  // case, digit, special character), so this can reject a bad password without
  // calling the API.
  const parsed = changePasswordRequestSchema.safeParse({ currentPassword, newPassword });
  if (!parsed.success) {
    return {
      generalError: null,
      fieldErrors: toFieldErrors(zodIssuesToDetails(parsed.error.issues)),
    };
  }

  try {
    await changePassword(parsed.data);
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { generalError: error.message, fieldErrors: toFieldErrors(error.details) };
    }
    throw error;
  }

  return redirect('/');
}

export function ChangePasswordPage() {
  const user = useLoaderData<typeof changePasswordLoader>();
  const actionData = useActionData<typeof changePasswordAction>();
  const navigation = useNavigation();
  const submitting = navigation.state === 'submitting';
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, actionData?.fieldErrors);

  return (
    <div className={styles.page}>
      <h1>Change your password</h1>

      {user.mustChangePassword && (
        <p className={styles.notice}>
          You're signing in with a temporary password. Choose a new one before you can continue.
        </p>
      )}
      <p className={styles.rules}>{PASSWORD_RULES_TEXT}</p>

      <Form method="post" ref={formRef} className={styles.form} noValidate>
        {actionData?.generalError && <FormError>{actionData.generalError}</FormError>}

        <PasswordField
          id="currentPassword"
          name="currentPassword"
          label="Current password"
          autoComplete="current-password"
          error={actionData?.fieldErrors.currentPassword}
        />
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
          {submitting ? 'Saving…' : 'Save new password'}
        </Button>
      </Form>
    </div>
  );
}
