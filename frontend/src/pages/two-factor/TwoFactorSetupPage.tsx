import { lazy, Suspense, useRef } from 'react';
import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from 'react-router';
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  ShouldRevalidateFunctionArgs,
} from 'react-router';
import { enableTwoFactorRequestSchema } from '@stubbi/shared';
import type { PublicUser } from '@stubbi/shared';
import { refreshSession } from '../../api/auth.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { enableTwoFactor, startTwoFactorSetup } from '../../api/twoFactor.ts';
import { requireUser, safeRedirectTarget } from '../../auth/guards.ts';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { PasswordField } from '../../components/PasswordField/PasswordField.tsx';
// Loaded only when this page needs it, so the QR library isn't part of every page load.
const QrCode = lazy(() =>
  import('../../components/QrCode/QrCode.tsx').then((module) => ({ default: module.QrCode })),
);
import { RecoveryCodes } from '../../components/RecoveryCodes/RecoveryCodes.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import styles from './TwoFactorSetupPage.module.scss';

// Setting up two-factor login (ADR-010), in three steps on one page:
//   1. the password again (so nobody at an unlocked computer can do it),
//   2. scan the QR code (or type the key) into an authenticator app, and type its code,
//   3. save the recovery codes.
// Support and Admin are sent here right after logging in until it is done; a requester
// comes here from the profile page.

export async function twoFactorSetupLoader({ request }: LoaderFunctionArgs): Promise<PublicUser> {
  const user = await requireUser(request);
  if (user.twoFactorEnabled) throw redirect('/profile');
  return user;
}

/**
 * React Router normally runs the loader again after the page's own form was sent. Here
 * that would undo the last step: once two-factor login is on, the loader sends the person
 * to their profile, before they have seen their recovery codes. So this page's loader
 * only runs again on a real navigation; the rest of the app (the menu) still updates.
 */
export function twoFactorSetupShouldRevalidate({
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs): boolean {
  return formMethod ? false : defaultShouldRevalidate;
}

type SetupActionData =
  | { step: 'password'; generalError: string | null; fieldErrors: FieldErrors }
  | {
      step: 'scan';
      secret: string;
      otpauthUri: string;
      generalError: string | null;
      fieldErrors: FieldErrors;
    }
  | { step: 'codes'; recoveryCodes: string[] };

export async function twoFactorSetupAction({
  request,
}: ActionFunctionArgs): Promise<SetupActionData> {
  const formData = await request.formData();
  const intent = String(formData.get('intent') ?? '');

  if (intent === 'start') {
    const password = String(formData.get('password') ?? '');
    if (!password) {
      return {
        step: 'password',
        generalError: null,
        fieldErrors: { password: 'Enter your password.' },
      };
    }
    try {
      const setup = await startTwoFactorSetup(password);
      return { step: 'scan', ...setup, generalError: null, fieldErrors: {} };
    } catch (error) {
      if (error instanceof ApiRequestError) {
        return {
          step: 'password',
          generalError: fieldlessMessage(error),
          fieldErrors: toFieldErrors(error.details),
        };
      }
      throw error;
    }
  }

  // intent "enable": the first code from the app. The secret and link travel along in
  // hidden fields, so the QR code can be shown again if the code was wrong.
  const secret = String(formData.get('secret') ?? '');
  const otpauthUri = String(formData.get('otpauthUri') ?? '');
  const parsed = enableTwoFactorRequestSchema.safeParse({
    code: String(formData.get('code') ?? ''),
  });
  if (!parsed.success) {
    return {
      step: 'scan',
      secret,
      otpauthUri,
      generalError: null,
      fieldErrors: toFieldErrors(zodIssuesToDetails(parsed.error.issues)),
    };
  }
  try {
    const { recoveryCodes } = await enableTwoFactor(parsed.data.code);
    // The access token still says "set up two-factor login first": a fresh one from the
    // refresh cookie opens the rest of the app.
    await refreshSession();
    return { step: 'codes', recoveryCodes };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return {
        step: 'scan',
        secret,
        otpauthUri,
        generalError: fieldlessMessage(error),
        fieldErrors: toFieldErrors(error.details),
      };
    }
    throw error;
  }
}

/** The API's message, unless it only says "see the fields" (those show next to them). */
function fieldlessMessage(error: ApiRequestError): string | null {
  return error.details && error.details.length > 0 ? null : error.message;
}

/** "JBSW Y3DP EHPK 3PXP": the key in groups of four, easier to type. */
function groupedKey(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

export function TwoFactorSetupPage() {
  const user = useLoaderData<typeof twoFactorSetupLoader>();
  const data = useActionData<typeof twoFactorSetupAction>();
  const navigation = useNavigation();
  const busy = navigation.state === 'submitting';
  // Where the person wanted to go before the login sent them here (?from=).
  const [searchParams] = useSearchParams();
  const next = user.mustSetUpTwoFactor ? safeRedirectTarget(searchParams.get('from')) : '/profile';
  // One ref for whichever of the two forms below is showing.
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, data?.step === 'codes' ? undefined : data?.fieldErrors);

  if (data?.step === 'codes') {
    return (
      <div className={styles.page}>
        <h1>Two-factor login is on</h1>
        <p>From now on you log in with your password and the code from your app.</p>
        <RecoveryCodes codes={data.recoveryCodes} />
        <p>
          <Link to={next} className={styles.continue}>
            I have saved the codes. Continue
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <h1>Set up two-factor login</h1>
      {user.mustSetUpTwoFactor ? (
        <p className={styles.notice}>
          Support and Admin accounts can read every ticket, so they log in with a code from a phone
          as well as the password. Set it up to continue.
        </p>
      ) : (
        <p>
          With two-factor login you need a code from your phone as well as your password, so a
          stolen password alone isn't enough to get into your account.
        </p>
      )}

      {data?.step === 'scan' ? (
        <section aria-labelledby="scan-heading" className={styles.step}>
          <h2 id="scan-heading">Add Stubbi to your authenticator app</h2>
          <p>
            Open an authenticator app on your phone (for example Microsoft Authenticator, Google
            Authenticator or Aegis), add an account and scan this code.
          </p>
          <Suspense fallback={<p>Loading the QR code…</p>}>
            <QrCode value={data.otpauthUri} label="QR code for your authenticator app" />
          </Suspense>
          <p>
            Can't scan it? Choose "enter a setup key" in the app and type:{' '}
            <code className={styles.key}>{groupedKey(data.secret)}</code>
          </p>
          <Form method="post" ref={formRef} className={styles.form} noValidate>
            <input type="hidden" name="intent" value="enable" />
            <input type="hidden" name="secret" value={data.secret} />
            <input type="hidden" name="otpauthUri" value={data.otpauthUri} />
            {data.generalError && <FormError>{data.generalError}</FormError>}
            <TextField
              id="code"
              name="code"
              label="The 6-digit code your app shows"
              inputMode="numeric"
              autoComplete="one-time-code"
              error={data.fieldErrors.code}
            />
            <Button type="submit" disabled={busy}>
              {busy ? 'Checking…' : 'Turn on two-factor login'}
            </Button>
          </Form>
        </section>
      ) : (
        <Form method="post" ref={formRef} className={styles.form} noValidate>
          <input type="hidden" name="intent" value="start" />
          {data?.generalError && <FormError>{data.generalError}</FormError>}
          <PasswordField
            id="password"
            name="password"
            label="Your password"
            autoComplete="current-password"
            error={data?.fieldErrors.password}
          />
          <Button type="submit" disabled={busy}>
            {busy ? 'Starting…' : 'Start'}
          </Button>
        </Form>
      )}
    </div>
  );
}
