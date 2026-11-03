import { useFetcher } from 'react-router';
import type { User } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { TemporaryPassword } from './TemporaryPassword.tsx';
import type { usersAction } from './usersAction.ts';
import styles from './ResetPasswordDialog.module.scss';

type ResetPasswordDialogProps = {
  user: User;
  onClose: () => void;
};

/**
 * Asks for confirmation, then sets a new temporary password for the user (the lost
 * password flow in docs/vision-and-features.md §3) and shows it once.
 */
export function ResetPasswordDialog({ user, onClose }: ResetPasswordDialogProps) {
  const fetcher = useFetcher<typeof usersAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';

  if (result?.temporaryPassword) {
    return (
      <Dialog open onClose={onClose} title="Password reset">
        <TemporaryPassword {...result.temporaryPassword} onDone={onClose} />
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title="Reset password">
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="reset-password" />
        <input type="hidden" name="id" value={user.id} />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <p>
          Create a new temporary password for <strong>{user.fullName}</strong>? Their current
          password stops working, and they must choose a new one the next time they log in.
        </p>

        <div className={styles.actions}>
          <Button type="submit" disabled={saving}>
            {saving ? 'Resetting…' : 'Reset password'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}
