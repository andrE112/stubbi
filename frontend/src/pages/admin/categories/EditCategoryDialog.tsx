import { useEffect, useRef } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import type { Category, GroupOption } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import type { categoriesAction } from './categoriesAction.ts';
import { TeamSelect } from './TeamSelect.tsx';
import styles from './EditCategoryDialog.module.scss';

type EditCategoryDialogProps = {
  category: Category;
  /** The active groups, for the team. */
  teams: GroupOption[];
  onClose: () => void;
};

/** A small form in a dialog to give a category a new name or another team (F-24). */
export function EditCategoryDialog({ category, teams, onClose }: EditCategoryDialogProps) {
  // See UserFormDialog.tsx for how a fetcher lets a form in a dialog use the page's action.
  const fetcher = useFetcher<typeof categoriesAction>();
  const result = fetcher.data;
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const saving = fetcher.state !== 'idle';

  // Once the changes are saved there is nothing left to show: close the dialog.
  useEffect(() => {
    if (result?.ok) {
      onClose();
    }
  }, [result, onClose]);

  return (
    <Dialog open onClose={onClose} title="Edit category">
      <fetcher.Form method="post" ref={formRef} noValidate>
        <input type="hidden" name="intent" value="edit" />
        <input type="hidden" name="id" value={category.id} />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <TextField
          id="edit-name"
          name="name"
          label="Name"
          autoComplete="off"
          defaultValue={category.name}
          error={result?.fieldErrors.name}
        />
        <TeamSelect
          id="edit-team"
          teams={teams}
          current={category.team}
          error={result?.fieldErrors.teamId}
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
