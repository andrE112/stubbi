import { useEffect } from 'react';
import { useFetcher } from 'react-router';
import type { User } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import type { usersAction } from './usersAction.ts';
import styles from './ResetPasswordDialog.module.scss';

type EndSessionsDialogProps = {
  user: User;
  onClose: () => void;
};

/**
 * Asks for confirmation, then logs the person out everywhere (F-27): e.g. a laptop that was
 * lost or a shared computer left logged in. Their password and everything else stay.
 */
export function EndSessionsDialog({ user, onClose }: EndSessionsDialogProps) {
  const fetcher = useFetcher<typeof usersAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';

  useEffect(() => {
    if (result?.ok) onClose();
  }, [result, onClose]);

  return (
    <Dialog open onClose={onClose} title="End all sessions">
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="end-sessions" />
        <input type="hidden" name="id" value={user.id} />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <p>
          Log <strong>{user.fullName}</strong> out on every device? They can log in again with their
          password. A page they have open right now stops working within 10 minutes.
        </p>

        <div className={styles.actions}>
          <Button type="submit" disabled={saving}>
            {saving ? 'Ending…' : 'End all sessions'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}
