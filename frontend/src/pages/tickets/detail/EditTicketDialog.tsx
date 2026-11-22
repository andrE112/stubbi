import { useEffect, useRef } from 'react';
import type { FormEvent } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import { TICKET_PRIORITIES } from '@stubbi/shared';
import type { Category, TicketDetail } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormActions } from '../../../components/FormActions/FormActions.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { MarkdownEditor } from '../../../components/MarkdownEditor/MarkdownEditor.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { PRIORITY_LABELS } from '../../../tickets/labels.ts';
import type { ticketAction } from './ticketAction.ts';

type EditTicketDialogProps = {
  ticket: TicketDetail;
  /** The active categories to choose from. Empty when the person may not change it. */
  categories: Category[];
  onClose: () => void;
};

/**
 * Edits the ticket. Which fields it shows comes from the API's `actions`: the text
 * (title, description) and/or priority and category. Only what the person changed is sent.
 */
export function EditTicketDialog({ ticket, categories, onClose }: EditTicketDialogProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const saving = fetcher.state !== 'idle';
  const { canEditText, canEditPriorityAndCategory } = ticket.actions;

  // After a successful save the page shows the new values, so the dialog closes.
  useEffect(() => {
    if (result?.ok) {
      onClose();
    }
  }, [result, onClose]);

  // The category the ticket has now may have been deactivated since: it is still listed,
  // so the select can show it instead of silently picking another one.
  const categoryOptions = categories.some((category) => category.id === ticket.category.id)
    ? categories
    : [...categories, { ...ticket.category, isActive: false }];

  // Instead of letting the form send everything, this takes out the fields that still
  // have the ticket's own value, so the history only records real changes.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const original: Record<string, string> = {
      title: ticket.title,
      description: ticket.description,
      priority: ticket.priority,
      categoryId: String(ticket.category.id),
    };
    for (const name of Object.keys(original)) {
      if (formData.get(name) === original[name]) formData.delete(name);
    }
    void fetcher.submit(formData, { method: 'post' });
  }

  return (
    <Dialog open onClose={onClose} title="Edit ticket">
      <fetcher.Form method="post" ref={formRef} noValidate onSubmit={handleSubmit}>
        <input type="hidden" name="intent" value="edit" />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        {canEditText && (
          <>
            <TextField
              id="edit-title"
              name="title"
              label="Title"
              autoComplete="off"
              defaultValue={ticket.title}
              error={result?.fieldErrors.title}
            />
            <MarkdownEditor
              id="edit-description"
              name="description"
              label="Description"
              rows={8}
              defaultValue={ticket.description}
              error={result?.fieldErrors.description}
            />
          </>
        )}

        {canEditPriorityAndCategory && (
          <>
            <Select
              id="edit-priority"
              name="priority"
              label="Priority"
              defaultValue={ticket.priority}
              error={result?.fieldErrors.priority}
            >
              {TICKET_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {PRIORITY_LABELS[priority]}
                </option>
              ))}
            </Select>
            <Select
              id="edit-category"
              name="categoryId"
              label="Category"
              defaultValue={String(ticket.category.id)}
              error={result?.fieldErrors.categoryId}
            >
              {categoryOptions.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </>
        )}

        <FormActions>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </FormActions>
      </fetcher.Form>
    </Dialog>
  );
}
