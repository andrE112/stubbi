import { useFetcher } from 'react-router';
import type { TicketDetail } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormActions } from '../../../components/FormActions/FormActions.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import type { ticketAction } from './ticketAction.ts';

type DeleteTicketDialogProps = {
  ticket: TicketDetail;
  onClose: () => void;
};

/** Asks for confirmation before deleting. After a successful delete the action redirects to the list. */
export function DeleteTicketDialog({ ticket, onClose }: DeleteTicketDialogProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const deleting = fetcher.state !== 'idle';

  return (
    <Dialog open onClose={onClose} title="Delete ticket">
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="delete" />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <p>
          Delete ticket <strong>{`#${ticket.id} ${ticket.title}`}</strong> for good? Its history is
          deleted with it. This cannot be undone.
        </p>

        <FormActions>
          <Button type="submit" disabled={deleting}>
            {deleting ? 'Deleting…' : 'Delete ticket'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </FormActions>
      </fetcher.Form>
    </Dialog>
  );
}
