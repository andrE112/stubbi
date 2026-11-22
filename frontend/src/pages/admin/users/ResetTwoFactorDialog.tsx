import { useEffect } from 'react';
import { useFetcher } from 'react-router';
import type { User } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import type { usersAction } from './usersAction.ts';
import styles from './ResetPasswordDialog.module.scss';

type ResetTwoFactorDialogProps = {
  user: User;
  onClose: () => void;
};

/**
 * Asks for confirmation, then switches the person's two-factor login off (ADR-010): for a
 * lost phone without recovery codes. They are signed out everywhere and set it up again.
 */
export function ResetTwoFactorDialog({ user, onClose }: ResetTwoFactorDialogProps) {
  const fetcher = useFetcher<typeof usersAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';

  // Done: the list shows "Off" now.
  useEffect(() => {
    if (result?.ok) onClose();
  }, [result, onClose]);

  return (
    <Dialog open onClose={onClose} title="Reset two-factor login">
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="reset-two-factor" />
        <input type="hidden" name="id" value={user.id} />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <p>
          Switch off two-factor login for <strong>{user.fullName}</strong>? Do this only if they
          lost their phone and their recovery codes. They are logged out everywhere;{' '}
          {user.role === 'REQUESTER'
            ? 'they can turn it on again on their profile page.'
            : 'they must set it up again at their next login.'}
        </p>

        <div className={styles.actions}>
          <Button type="submit" disabled={saving}>
            {saving ? 'Resetting…' : 'Reset two-factor login'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}
