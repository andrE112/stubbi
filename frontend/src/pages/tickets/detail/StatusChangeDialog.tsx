import { useEffect, useRef } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import { CLOSE_REASONS } from '@stubbi/shared';
import type { TicketStatus, TicketTransitionOption } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { Dialog } from '../../../components/Dialog/Dialog.tsx';
import { FormActions } from '../../../components/FormActions/FormActions.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { MarkdownEditor } from '../../../components/MarkdownEditor/MarkdownEditor.tsx';
import type { MentionCandidate } from '../../../components/MarkdownEditor/mentions.ts';
import { CLOSE_REASON_LABELS, transitionLabel } from '../../../tickets/labels.ts';
import type { ticketAction } from './ticketAction.ts';

type StatusChangeDialogProps = {
  /** The ticket's current status. */
  from: TicketStatus;
  /** The change to make, with what the API says it needs. */
  transition: TicketTransitionOption;
  /** Who can be @-mentioned in the note. The requester too: it is public. */
  mentionCandidates: MentionCandidate[];
  onClose: () => void;
};

/**
 * Asks for what a status change needs: a comment (required or optional) and, when
 * closing without a solution, the reason. What is required comes from the API's `actions`.
 */
export function StatusChangeDialog({
  from,
  transition,
  mentionCandidates,
  onClose,
}: StatusChangeDialogProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const saving = fetcher.state !== 'idle';
  const label = transitionLabel(from, transition);

  // After a successful change the page shows the new status, so the dialog closes.
  useEffect(() => {
    if (result?.ok) {
      onClose();
    }
  }, [result, onClose]);

  return (
    <Dialog open onClose={onClose} title={label}>
      <fetcher.Form method="post" ref={formRef} noValidate>
        {/* Hidden fields tell the action what to do, and what this change requires. */}
        <input type="hidden" name="intent" value="status" />
        <input type="hidden" name="status" value={transition.to} />
        <input type="hidden" name="commentRequired" value={String(transition.commentRequired)} />
        <input
          type="hidden"
          name="closeReasonRequired"
          value={String(transition.closeReasonRequired)}
        />

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        {transition.closeReasonRequired && (
          <Select
            id="status-closeReason"
            name="closeReason"
            label="Reason"
            defaultValue=""
            error={result?.fieldErrors.closeReason}
          >
            <option value="">Choose a reason…</option>
            {CLOSE_REASONS.map((reason) => (
              <option key={reason} value={reason}>
                {CLOSE_REASON_LABELS[reason]}
              </option>
            ))}
          </Select>
        )}

        <MarkdownEditor
          id="status-comment"
          name="comment"
          label={transition.commentRequired ? 'Comment' : 'Comment (optional)'}
          error={result?.fieldErrors.comment}
          mentionCandidates={mentionCandidates}
        />

        <FormActions>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : label}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </FormActions>
      </fetcher.Form>
    </Dialog>
  );
}
