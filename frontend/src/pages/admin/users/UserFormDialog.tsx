import { useEffect, useRef } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import { ROLES } from '@stubbi/shared';
import type { User } from '@stubbi/shared';
import { ROLE_LABELS } from '../../../auth/roles.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { TemporaryPassword } from './TemporaryPassword.tsx';
import type { usersAction } from './usersAction.ts';
import styles from './UserFormDialog.module.scss';

type UserFormDialogProps = {
  /** The user to edit. Leave it out to create a new user. */
  user?: User;
  onClose: () => void;
};

/**
 * The form for creating a user or editing one. Creating ends in a second step inside
 * the same dialog: the temporary password the API generated, shown once.
 *
 * The page only mounts this component while the dialog is wanted, so every opening
 * starts with a fresh form and a fresh fetcher.
 */
export function UserFormDialog({ user, onClose }: UserFormDialogProps) {
  // A fetcher submits a form to the route's action *without navigating*, and keeps
  // the action's answer in `fetcher.data`. That is what a form inside a dialog needs:
  // the page stays where it is, and the dialog can show the errors.
  const fetcher = useFetcher<typeof usersAction>();
  const result = fetcher.data;
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const saving = fetcher.state !== 'idle';
  const isEdit = user !== undefined;

  // After a successful edit there is nothing left to show, so the dialog closes.
  // (After a successful create it stays open to show the temporary password.)
  useEffect(() => {
    if (result?.ok && !result.temporaryPassword) {
      onClose();
    }
  }, [result, onClose]);

  if (result?.temporaryPassword) {
    return (
      <Dialog open onClose={onClose} title="User created">
        <TemporaryPassword {...result.temporaryPassword} onDone={onClose} />
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? 'Edit user' : 'New user'}>
      <fetcher.Form method="post" ref={formRef} noValidate>
        {/* Hidden fields tell the action what to do and to whom. */}
        <input type="hidden" name="intent" value={isEdit ? 'update' : 'create'} />
        {isEdit && <input type="hidden" name="id" value={user.id} />}

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <TextField
          id="user-fullName"
          name="fullName"
          label="Full name"
          autoComplete="off"
          defaultValue={user?.fullName}
          error={result?.fieldErrors.fullName}
        />
        <TextField
          id="user-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="off"
          defaultValue={user?.email}
          error={result?.fieldErrors.email}
        />
        <Select
          id="user-role"
          name="role"
          label="Role"
          defaultValue={user?.role ?? 'REQUESTER'}
          error={result?.fieldErrors.role}
        >
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </Select>

        {!isEdit && (
          <p className={styles.hint}>
            A temporary password is generated for the new account. You will see it once.
          </p>
        )}

        <div className={styles.actions}>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Create user'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}
