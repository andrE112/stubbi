import { useEffect } from 'react';
import { useFetcher } from 'react-router';
import type { Category } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import type { categoriesAction } from './categoriesAction.ts';
import styles from './RenameCategoryDialog.module.scss';

type RenameCategoryDialogProps = {
  category: Category;
  onClose: () => void;
};

/** A small form in a dialog to give a category a new name. */
export function RenameCategoryDialog({ category, onClose }: RenameCategoryDialogProps) {
  // See UserFormDialog.tsx for how a fetcher lets a form in a dialog use the page's action.
  const fetcher = useFetcher<typeof categoriesAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';

  // Once the new name is saved there is nothing left to show: close the dialog.
  useEffect(() => {
    if (result?.ok) {
      onClose();
    }
  }, [result, onClose]);

  return (
    <Dialog open onClose={onClose} title="Rename category">
      <fetcher.Form method="post" noValidate>
        <input type="hidden" name="intent" value="rename" />
        <input type="hidden" name="id" value={category.id} />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <TextField
          id="rename-name"
          name="name"
          label="Name"
          autoComplete="off"
          defaultValue={category.name}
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
