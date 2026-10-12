import { Form, redirect, useActionData, useNavigation } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { loginRequestSchema } from '@stubbi/shared';
import { login } from '../../api/auth.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { redirectIfAuthenticated } from '../../auth/guards.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { PasswordField } from '../../components/PasswordField/PasswordField.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import styles from './LoginPage.module.scss';

// If someone is already logged in, there's no need to show the login form again.
export async function loginLoader(): Promise<null> {
  await redirectIfAuthenticated();
  return null;
}

type LoginActionData = {
  generalError: string | null;
  fieldErrors: FieldErrors;
};

// Handles the <Form method="post"> submission below. Runs in the browser (this app
// has no server to send it to), but React Router treats it exactly like a server
// action: it gets the submitted form data and returns data for the page, or a
// redirect.
export async function loginAction({
  request,
}: ActionFunctionArgs): Promise<LoginActionData | Response> {
  const formData = await request.formData();
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');

  // Checked with the same schema the backend uses, so the rules can never disagree.
  // Catches an empty/invalid email before any request is sent.
  const parsed = loginRequestSchema.safeParse({ email, password });
  if (!parsed.success) {
    return {
      generalError: null,
      fieldErrors: toFieldErrors(zodIssuesToDetails(parsed.error.issues)),
    };
  }

  try {
    await login(parsed.data);
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { generalError: error.message, fieldErrors: toFieldErrors(error.details) };
    }
    throw error;
  }

  // ?from=... is set by the requireUser() guard when it redirected a logged-out
  // visitor here; only accept a path on this site, never a full URL, so a crafted
  // link can't send a logged-in user somewhere else.
  const from = new URL(request.url).searchParams.get('from');
  return redirect(from && from.startsWith('/') ? from : '/');
}

export function LoginPage() {
  const actionData = useActionData<typeof loginAction>();
  const navigation = useNavigation();
  const submitting = navigation.state === 'submitting';

  return (
    <div className={styles.page}>
      <h1>Log in</h1>

      <Form method="post" className={styles.form} noValidate>
        {actionData?.generalError && <FormError>{actionData.generalError}</FormError>}

        <TextField
          id="email"
          name="email"
          label="Email"
          type="email"
          autoComplete="username"
          error={actionData?.fieldErrors.email}
        />
        <PasswordField
          id="password"
          name="password"
          label="Password"
          autoComplete="current-password"
          error={actionData?.fieldErrors.password}
        />

        <Button type="submit" disabled={submitting}>
          {submitting ? 'Logging in…' : 'Log in'}
        </Button>
      </Form>
    </div>
  );
}
