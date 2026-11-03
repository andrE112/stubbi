import { useState } from 'react';
import { Button } from '../../../components/Button/Button.tsx';
import styles from './TemporaryPassword.module.scss';

type TemporaryPasswordProps = {
  fullName: string;
  email: string;
  password: string;
  /** Called by the "Done" button, which closes the dialog this is shown in. */
  onDone: () => void;
};

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * Shows a temporary password inside a dialog, after a user was created or a password
 * was reset. The API never shows it again, so the text says so loudly.
 */
export function TemporaryPassword({ fullName, email, password, onDone }: TemporaryPasswordProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle');

  async function handleCopy() {
    try {
      // The clipboard API is only available on secure pages (https or localhost) and
      // the browser may refuse it, so a failure is expected now and then.
      await navigator.clipboard.writeText(password);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <div>
      <p>
        Temporary password for <strong>{fullName}</strong> ({email}):
      </p>
      {/* data-testid gives the end-to-end test a stable way to read the password,
          independent of the styling or the wording around it. */}
      <p className={styles.password} data-testid="temporary-password">
        {password}
      </p>

      <p className={styles.warning}>
        This password is shown <strong>only once</strong>. Copy it now and pass it on to the user.
        They must change it when they log in for the first time.
      </p>

      <div className={styles.actions}>
        {/* autoFocus puts the keyboard focus here as soon as this appears, because the
            form the person was just typing in is gone. */}
        <Button onClick={handleCopy} autoFocus>
          Copy
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Done
        </Button>
      </div>

      {/* role="status" makes a screen reader announce the result of the Copy button. */}
      <p role="status" className={styles.copyStatus}>
        {copyState === 'copied' && 'Copied to the clipboard.'}
        {copyState === 'failed' && 'Copying failed. Select the password and copy it by hand.'}
      </p>
    </div>
  );
}
