import { useEffect, useRef, useState } from 'react';
import { Link, useFetcher } from 'react-router';
import type { TwoFactorStatus } from '@stubbi/shared';
import { Button } from '../../components/Button/Button.tsx';
import { Dialog } from '../../components/Dialog/Dialog.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { PasswordField } from '../../components/PasswordField/PasswordField.tsx';
import { RecoveryCodes } from '../../components/RecoveryCodes/RecoveryCodes.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import { formatDate } from '../../tickets/format.ts';
import type { profileAction } from './ProfilePage.tsx';
import styles from './ProfilePage.module.scss';

type TwoFactorSectionProps = { status: TwoFactorStatus | null };

/**
 * Two-factor login on the profile page (ADR-010): whether it is on, how many recovery
 * codes are left, new recovery codes, and (requesters only) turning it on and off.
 */
export function TwoFactorSection({ status }: TwoFactorSectionProps) {
  const [dialog, setDialog] = useState<'renew' | 'disable' | null>(null);

  return (
    <section aria-labelledby="two-factor-heading" className={styles.section}>
      <h2 id="two-factor-heading">Two-factor login</h2>
      {!status ? (
        <p role="status">
          Your two-factor setting could not be loaded. Reload the page to try again.
        </p>
      ) : status.enabled ? (
        <>
          <p>
            On since {formatDate(status.enabledAt!)}. You log in with your password and a code from
            your authenticator app.{' '}
            {status.recoveryCodesLeft === 1
              ? '1 recovery code is left.'
              : `${status.recoveryCodesLeft} recovery codes are left.`}
          </p>
          <div className={styles.buttons}>
            <Button variant="secondary" onClick={() => setDialog('renew')}>
              New recovery codes
            </Button>
            {/* Support and Admin must keep it (the API refuses too). */}
            {!status.required && (
              <Button variant="secondary" onClick={() => setDialog('disable')}>
                Turn off
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <p>
            Off. With it on, you log in with your password and a code from an app on your phone, so
            a stolen password alone isn't enough.
          </p>
          <p>
            <Link to="/two-factor/setup">Turn on two-factor login</Link>
          </p>
        </>
      )}

      {dialog && <PasswordAndCodeDialog kind={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

/** Password and a current code, for new recovery codes or for turning it off. */
function PasswordAndCodeDialog({
  kind,
  onClose,
}: {
  kind: 'renew' | 'disable';
  onClose: () => void;
}) {
  const fetcher = useFetcher<typeof profileAction>();
  const result = fetcher.data;
  const busy = fetcher.state !== 'idle';
  const title = kind === 'renew' ? 'New recovery codes' : 'Turn off two-factor login';

  // Turned off: nothing more to show, the section below says "Off" now.
  const turnedOff = kind === 'disable' && result?.ok === true;
  useEffect(() => {
    if (turnedOff) onClose();
  }, [turnedOff, onClose]);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.ok === false ? result.fieldErrors : undefined);

  // New codes are shown once, in place of the form.
  if (result?.recoveryCodes) {
    return (
      <Dialog open onClose={onClose} title={title}>
        <RecoveryCodes codes={result.recoveryCodes} />
        <div className={styles.buttons}>
          <Button onClick={onClose}>Done</Button>
        </div>
      </Dialog>
    );
  }
  const errors = result?.ok === false ? result : null;

  return (
    <Dialog open onClose={onClose} title={title}>
      <fetcher.Form method="post" ref={formRef} noValidate className={styles.dialogForm}>
        <input
          type="hidden"
          name="intent"
          value={kind === 'renew' ? 'renew-codes' : 'disable-two-factor'}
        />
        <p>
          {kind === 'renew'
            ? 'Your old recovery codes stop working.'
            : 'You will log in with your password only.'}{' '}
          Confirm with your password and the code your app shows now (or a recovery code).
        </p>
        {errors?.generalError && <FormError>{errors.generalError}</FormError>}
        <PasswordField
          id="two-factor-password"
          name="password"
          label="Your password"
          autoComplete="current-password"
          error={errors?.fieldErrors?.password}
        />
        <TextField
          id="two-factor-code"
          name="code"
          label="Code from your app"
          autoComplete="one-time-code"
          error={errors?.fieldErrors?.code}
        />
        <div className={styles.buttons}>
          <Button type="submit" disabled={busy}>
            {kind === 'renew' ? 'Make new codes' : 'Turn off'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}
