import { useState } from 'react';
import type { FormEvent } from 'react';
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
  assignableUsers: UserOption[];
  /** The person looking at the page, for the "Assign to me" button. */
  currentUserId: number;
};

/**
 * Who works on the ticket: everyone assigned, each with a button to remove them, a
 * dropdown to add somebody, and "Assign to me". It only exists on the page when the API's
 * `actions.canAssign` says the person may assign.
 *
 * Every change sends the complete new list (the API replaces the old one with it), so
 * adding somebody sends everyone already assigned plus the new person.
 */
export function AssignControl({ ticket, assignableUsers, currentUserId }: AssignControlProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';
  // The message about the people themselves is more helpful than the API's general
  // "The request contains invalid fields.", so it comes first.
  const error = result?.fieldErrors.assigneeIds ?? result?.generalError;
  // The person chosen in the dropdown, '' while nobody is.
  const [chosenId, setChosenId] = useState('');

  const assignees = ticket.assignees;
  const assigneeIds = assignees.map((person) => person.id);
  // Only people who aren't assigned yet can be added. (A deactivated assignee is missing
  // from `assignableUsers`, but still shows below as assigned.)
  const addable = assignableUsers.filter((person) => !assigneeIds.includes(person.id));
  // Once work has started somebody stays responsible (the API refuses an empty list), so
  // the last assignee can't be removed then.
  const keepsLast = ticket.status !== 'NEW' && assignees.length === 1;
  const offerAssignToMe = !assigneeIds.includes(currentUserId);

  // Sends the new list to the page's action as one `assigneeId` field per person.
  function save(ids: number[]) {
    const formData = new FormData();
    formData.append('intent', 'assign');
    for (const id of ids) formData.append('assigneeId', String(id));
    void fetcher.submit(formData, { method: 'post' });
  }

  function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosenId !== '') save([...assigneeIds, Number(chosenId)]);
  }

  return (
    <form className={styles.control} aria-label="Assign ticket" onSubmit={handleAdd}>
      {error && <FormError>{error}</FormError>}

      <p id="assignees-label" className={styles.heading}>
        Assignees
      </p>
      {assignees.length > 0 ? (
        <ul aria-labelledby="assignees-label" className={styles.chips}>
          {assignees.map((person) => (
            <li
              key={person.id}
              className={keepsLast ? `${styles.chip} ${styles.fixed}` : styles.chip}
            >
              {person.fullName}
              {!keepsLast && (
                <button
                  type="button"
                  aria-label={`Remove ${person.fullName}`}
                  title={`Remove ${person.fullName}`}
                  className={styles.remove}
                  disabled={saving}
                  onClick={() => save(assigneeIds.filter((id) => id !== person.id))}
                >
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>Nobody is assigned yet.</p>
      )}
      {keepsLast && (
        <p className={styles.hint}>
          A ticket that is being worked on needs at least one assignee. Add somebody else to hand it
          over.
        </p>
      )}

      {(addable.length > 0 || offerAssignToMe) && (
        <div className={styles.row}>
          {addable.length > 0 && (
            <>
              <Select
                id="assign-assignee"
                label="Add an assignee"
                value={chosenId}
                onChange={(event) => setChosenId(event.currentTarget.value)}
              >
                <option value="">Choose a person…</option>
                {addable.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.fullName}
                  </option>
                ))}
              </Select>
              <div className={styles.buttons}>
                <Button type="submit" disabled={saving || chosenId === ''}>
                  Add
                </Button>
              </div>
            </>
          )}
          {offerAssignToMe && (
            <div className={styles.buttons}>
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => save([...assigneeIds, currentUserId])}
              >
                Assign to me
              </Button>
            </div>
          )}
        </div>
      )}
    </form>
  );
}
