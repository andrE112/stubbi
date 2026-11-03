import { useFetcher } from 'react-router';
import type { TicketDetail, UserOption } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import type { ticketAction } from './ticketAction.ts';
import styles from './AssignControl.module.scss';

type AssignControlProps = {
  ticket: TicketDetail;
  /** The active Support and Admin users the ticket can be assigned to. */
  assignees: UserOption[];
  /** The person looking at the page, for the "Assign to me" button. */
  currentUserId: number;
};

/**
 * Pick who works on the ticket, or take it yourself. It only exists on the page when
 * the API's `actions.canAssign` says the person may assign.
 */
export function AssignControl({ ticket, assignees, currentUserId }: AssignControlProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';
  const assigneeId = ticket.assignee?.id;
  const error = result?.generalError ?? result?.fieldErrors.assigneeId;

  // The current assignee may have been deactivated since, and is then missing from the
  // list of active people. They are added back, so the dropdown shows who really has the
  // ticket instead of silently showing (and on "Assign" choosing) somebody else.
  const options =
    ticket.assignee && !assignees.some((person) => person.id === ticket.assignee?.id)
      ? [...assignees, ticket.assignee]
      : assignees;

  return (
    <fetcher.Form method="post" className={styles.control} aria-label="Assign ticket">
      <input type="hidden" name="intent" value="assign" />

      {error && <FormError>{error}</FormError>}

      <div className={styles.row}>
        {/* `key` makes the dropdown start over with the new assignee after a change. */}
        <Select
          key={assigneeId ?? 'none'}
          id="assign-assignee"
          name="assigneeId"
          label="Assignee"
          defaultValue={assigneeId === undefined ? '' : String(assigneeId)}
        >
          {/* Once work has started somebody stays responsible (the API refuses to unassign),
              so "Unassigned" is only offered while the ticket is new or has nobody yet. */}
          {(ticket.status === 'NEW' || assigneeId === undefined) && (
            <option value="">Unassigned</option>
          )}
          {options.map((person) => (
            <option key={person.id} value={person.id}>
              {person.fullName}
            </option>
          ))}
        </Select>
        <div className={styles.buttons}>
          <Button type="submit" disabled={saving}>
            Assign
          </Button>
          {assigneeId !== currentUserId && (
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() =>
                // Sends the same fields the form would, with yourself picked.
                void fetcher.submit(
                  { intent: 'assign', assigneeId: String(currentUserId) },
                  { method: 'post' },
                )
              }
            >
              Assign to me
            </Button>
          )}
        </div>
      </div>
    </fetcher.Form>
  );
}
