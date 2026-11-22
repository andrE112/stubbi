import { useEffect, useRef } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import type { Group } from '@stubbi/shared';
import { Button } from '../../components/Button/Button.tsx';
import { Dialog } from '../../components/Dialog/Dialog.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import type { groupsAction } from './groupsAction.ts';
import styles from './RenameGroupDialog.module.scss';

type RenameGroupDialogProps = {
  group: Group;
  onClose: () => void;
};

/** A small form in a dialog to give a group a new name (admins), like RenameCategoryDialog. */
export function RenameGroupDialog({ group, onClose }: RenameGroupDialogProps) {
  const fetcher = useFetcher<typeof groupsAction>();
  const result = fetcher.data;
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const saving = fetcher.state !== 'idle';

  // Once the new name is saved there is nothing left to show: close the dialog.
  useEffect(() => {
    if (result?.ok) onClose();
  }, [result, onClose]);

  return (
    <Dialog open onClose={onClose} title="Rename group">
      <fetcher.Form method="post" ref={formRef} noValidate>
        <input type="hidden" name="intent" value="rename" />
        <input type="hidden" name="id" value={group.id} />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <TextField
          id={`rename-group-${group.id}`}
          name="name"
          label="Name"
          autoComplete="off"
          defaultValue={group.name}
          error={result?.fieldErrors.name}
        />

        <div className={styles.actions}>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}
