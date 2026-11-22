import { useRef, useState } from 'react';
import { Form, redirect, useActionData, useNavigation } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { loginCodeRequestSchema, loginRequestSchema } from '@stubbi/shared';
import { getCachedUser, login, loginWithCode } from '../../api/auth.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { firstPageFor, redirectIfAuthenticated, safeRedirectTarget } from '../../auth/guards.ts';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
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
  /** Which step to show: the password, or the code from the app (two-factor login, ADR-010). */
  step: 'password' | 'code';
  generalError: string | null;
  fieldErrors: FieldErrors;
};

/** After a successful login: where the person wanted to go, unless a forced step comes first. */
function afterLogin(request: Request): Response {
  const user = getCachedUser();
  const first = user ? firstPageFor(user) : '/';
  const from = new URL(request.url).searchParams.get('from');
  // The two-factor setup passes the target on, so the person still gets there afterwards.
  if (first === '/two-factor/setup' && from) {
    return redirect(`${first}?from=${encodeURIComponent(from)}`);
  }
  if (first !== '/') return redirect(first);
  return redirect(safeRedirectTarget(from));
}

// Handles both <Form method="post"> submissions below, told apart by `intent`. Runs in the
// browser (this app has no server to send it to), but React Router treats it exactly like
// a server action: it gets the submitted form data and returns data for the page, or a
// redirect.
export async function loginAction({
  request,
}: ActionFunctionArgs): Promise<LoginActionData | Response> {
  const formData = await request.formData();

  if (formData.get('intent') === 'code') {
    const parsed = loginCodeRequestSchema.safeParse({ code: String(formData.get('code') ?? '') });
    if (!parsed.success) {
      return {
        step: 'code',
        generalError: null,
        fieldErrors: toFieldErrors(zodIssuesToDetails(parsed.error.issues)),
      };
    }
    try {
      await loginWithCode(parsed.data);
    } catch (error) {
      if (error instanceof ApiRequestError) {
        // 401: the 5 minutes ran out, or too many wrong codes. Back to the password.
        if (error.status === 401) {
          return { step: 'password', generalError: error.message, fieldErrors: {} };
        }
        return { step: 'code', generalError: null, fieldErrors: toFieldErrors(error.details) };
      }
      throw error;
    }
    return afterLogin(request);
  }

  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');

  // Checked with the same schema the backend uses, so the rules can never disagree.
  // Catches an empty/invalid email before any request is sent.
  const parsed = loginRequestSchema.safeParse({ email, password });
  if (!parsed.success) {
    return {
      step: 'password',
      generalError: null,
      fieldErrors: toFieldErrors(zodIssuesToDetails(parsed.error.issues)),
    };
  }

  try {
    const result = await login(parsed.data);
    if (result === 'code-needed') return { step: 'code', generalError: null, fieldErrors: {} };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return {
        step: 'password',
        generalError: error.message,
        fieldErrors: toFieldErrors(error.details),
      };
    }
    throw error;
  }

  return afterLogin(request);
}

export function LoginPage() {
  const actionData = useActionData<typeof loginAction>();
  const navigation = useNavigation();
  const submitting = navigation.state === 'submitting';
  // Hooks must run before the early return below, on every render.
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, actionData?.fieldErrors);

  if (actionData?.step === 'code') {
    return <CodeStep actionData={actionData} submitting={submitting} />;
  }

  return (
    <div className={styles.page}>
      <h1>Log in</h1>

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

/**
 * The second step of a two-factor login (ADR-010): the 6-digit code from the app, or a
 * recovery code for someone without their phone.
 */
function CodeStep({
  actionData,
  submitting,
}: {
  actionData: LoginActionData;
  submitting: boolean;
}) {
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, actionData.fieldErrors);

  return (
    <div className={styles.page}>
      <h1>Enter your code</h1>
      <p className={styles.hint}>
        {useRecoveryCode
          ? 'Type one of the recovery codes you saved when you set up two-factor login. Each one works once.'
          : 'Open the authenticator app on your phone and type the 6-digit code it shows for Stubbi.'}
      </p>

      <Form method="post" ref={formRef} className={styles.form} noValidate>
        <input type="hidden" name="intent" value="code" />
        {actionData.generalError && <FormError>{actionData.generalError}</FormError>}

        {/* A new key when switching, so the field starts empty with the right keyboard. */}
        <TextField
          key={useRecoveryCode ? 'recovery' : 'app'}
          id="code"
          name="code"
          label={useRecoveryCode ? 'Recovery code' : 'Code from your app'}
          inputMode={useRecoveryCode ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoFocus
          error={actionData.fieldErrors.code}
        />

        <Button type="submit" disabled={submitting}>
          {submitting ? 'Checking…' : 'Log in'}
        </Button>
      </Form>

      <button
        type="button"
        className={styles.linkButton}
        onClick={() => setUseRecoveryCode(!useRecoveryCode)}
      >
        {useRecoveryCode
          ? 'Use the code from my app'
          : "I don't have my phone: use a recovery code"}
      </button>
    </div>
  );
}
