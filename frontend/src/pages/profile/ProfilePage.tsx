import { useState } from 'react';
import { Link, useFetcher, useLoaderData } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { passwordAndCodeRequestSchema } from '@stubbi/shared';
import { refreshSession } from '../../api/auth.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { getNotificationPreferences, setNotificationPreferences } from '../../api/notifications.ts';
import { disableTwoFactor, getTwoFactorStatus, renewRecoveryCodes } from '../../api/twoFactor.ts';
import { getUserStats } from '../../api/stats.ts';
import { requireUser } from '../../auth/guards.ts';
import { ROLE_LABELS } from '../../auth/roles.ts';
import { FormError } from '../../components/FormError/FormError.tsx';
import { TwoFactorSection } from './TwoFactorSection.tsx';
import { UserStatsView } from './UserStats.tsx';
import styles from './ProfilePage.module.scss';

// Every role may open its own profile, so the guard only checks for a login. The page
// shows the account, the email switch (F-15), two-factor login (ADR-010) and the person's
// statistics (F-22).
export async function profileLoader({ request }: LoaderFunctionArgs) {
  const user = await requireUser(request);
  // If the numbers or the email setting can't be loaded, the rest of the page (and
  // "Change your password") still works: that part is left out with a short note instead.
  // Both requests at once: neither needs the other's answer.
  const [stats, preferences, twoFactor] = await Promise.all([
    getUserStats(user.id).catch(() => null),
    getNotificationPreferences().catch(() => null),
    getTwoFactorStatus().catch(() => null),
  ]);
  return { user, stats, preferences, twoFactor };
}

/**
 * What the action hands back: `ok` for the email switch and for turning two-factor login
 * off, the new recovery codes, or what was wrong in the form.
 */
export type ProfileActionResult = {
  ok: boolean;
  recoveryCodes?: string[];
  generalError?: string | null;
  fieldErrors?: FieldErrors;
};

/**
 * The profile page's action. Without an `intent` it saves the email switch (the form sends
 * `emailNotifications` as "true" or "false"); 'renew-codes' and 'disable-two-factor' come
 * from the two-factor dialogs.
 */
export async function profileAction({ request }: ActionFunctionArgs): Promise<ProfileActionResult> {
  const formData = await request.formData();
  const intent = String(formData.get('intent') ?? '');

  if (intent === 'renew-codes' || intent === 'disable-two-factor') {
    const parsed = passwordAndCodeRequestSchema.safeParse({
      password: String(formData.get('password') ?? ''),
      code: String(formData.get('code') ?? ''),
    });
    if (!parsed.success) {
      return { ok: false, fieldErrors: toFieldErrors(zodIssuesToDetails(parsed.error.issues)) };
    }
    const { password, code } = parsed.data;
    try {
      if (intent === 'renew-codes') {
        return { ok: true, ...(await renewRecoveryCodes(password, code)) };
      }
      await disableTwoFactor(password, code);
      // The remembered user still says "two-factor login on".
      await refreshSession();
      return { ok: true };
    } catch (error) {
      if (error instanceof ApiRequestError) {
        const hasFields = error.details !== undefined && error.details.length > 0;
        return {
          ok: false,
          generalError: hasFields ? null : error.message,
          fieldErrors: toFieldErrors(error.details),
        };
      }
      throw error;
    }
  }

  try {
    await setNotificationPreferences({
      emailNotifications: formData.get('emailNotifications') === 'true',
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function ProfilePage() {
  const { user, stats, preferences, twoFactor } = useLoaderData<typeof profileLoader>();

  return (
    <div className={styles.page}>
      <h1>Your profile</h1>

      {/* A description list (<dl>) pairs a term with its value, which is exactly what
          a "Name: Ada" style list is, and screen readers announce that pairing. */}
      <dl className={styles.details}>
        <dt>Name</dt>
        <dd>{user.fullName}</dd>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Role</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
      </dl>

      <p>
        <Link to="/change-password">Change your password</Link>
      </p>

      <section aria-labelledby="notifications-heading" className={styles.section}>
        <h2 id="notifications-heading">Notifications</h2>
        {preferences ? (
          <EmailSwitch emailNotifications={preferences.emailNotifications} />
        ) : (
          <p role="status">Your email setting could not be loaded. Reload the page to try again.</p>
        )}
      </section>

      <TwoFactorSection status={twoFactor} />

      {stats ? (
        <UserStatsView stats={stats} own />
      ) : (
        <p role="status">Your statistics could not be loaded. Reload the page to try again.</p>
      )}
    </div>
  );
}

/**
 * The switch for notification emails (F-15). It saves as soon as it is clicked: a fetcher
 * sends the new value to the page's action without leaving the page.
 */
function EmailSwitch({ emailNotifications }: { emailNotifications: boolean }) {
  const fetcher = useFetcher<typeof profileAction>();
  // What the box shows. It changes the moment it is clicked, without waiting for the
  // server, so the click feels instant (an "optimistic" update).
  const [checked, setChecked] = useState(emailNotifications);
  const failed = fetcher.state === 'idle' && fetcher.data?.ok === false;

  return (
    <>
      <label className={styles.switch}>
        <input
          type="checkbox"
          // If saving failed, the box goes back to what is really saved.
          checked={failed ? emailNotifications : checked}
          onChange={(event) => {
            setChecked(event.target.checked);
            void fetcher.submit(
              { emailNotifications: String(event.target.checked) },
              { method: 'post' },
            );
          }}
        />
        Email me when something happens on my tickets
      </label>
      <p className={styles.hint}>
        The bell at the top always shows your notifications, with or without emails.
      </p>
      {failed && <FormError>Your email setting could not be saved. Try again.</FormError>}
    </>
  );
}
