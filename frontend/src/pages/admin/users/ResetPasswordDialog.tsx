import { useFetcher } from 'react-router';
import type { User } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { LinkSent } from './LinkSent.tsx';
import type { usersAction } from './usersAction.ts';
import styles from './ResetPasswordDialog.module.scss';

type ResetPasswordDialogProps = {
  user: User;
  onClose: () => void;
};

/**
 * Asks for confirmation, then emails the person a link to choose a new password (ADR-012).
 * The admin never sees a password. Their old password and sessions stop at once; their
 * two-factor login stays as it is.
 */
export function ResetPasswordDialog({ user, onClose }: ResetPasswordDialogProps) {
  const fetcher = useFetcher<typeof usersAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';

  if (result?.linkSent) {
    return (
      <Dialog open onClose={onClose} title="Password reset">
        <LinkSent {...result.linkSent} onDone={onClose} />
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
          Email <strong>{user.fullName}</strong> a link to choose a new password? Their current
          password stops working at once and they are logged out everywhere. Their two-factor login
          stays as it is.
        </p>

        <div className={styles.actions}>
          <Button type="submit" disabled={saving}>
            {saving ? 'Sending…' : 'Send link'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}
