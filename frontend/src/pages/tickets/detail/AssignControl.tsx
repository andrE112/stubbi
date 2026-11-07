import { useState } from 'react';
import type { FormEvent } from 'react';
import { useFetcher } from 'react-router';
import type { GroupOption, TicketDetail, UserOption } from '@stubbi/shared';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import type { ticketAction } from './ticketAction.ts';
import styles from './AssignControl.module.scss';
import { joinNodes } from '../../../components/UserName/joinNodes.tsx';
import { UserName } from '../../../components/UserName/UserName.tsx';

type AssignControlProps = {
  ticket: TicketDetail;
  /** The active Support and Admin users the ticket can be assigned to. */
  assignableUsers: UserOption[];
  /** The active groups the ticket can be assigned to. */
  assignableGroups: GroupOption[];
  /** The person looking at the page, for the "Assign to me" button. */
  currentUserId: number;
};

/**
 * Who works on the ticket: everyone assigned and every assigned group (with its current
 * members), each with a button to remove them, dropdowns to add a person or a group, and
 * "Assign to me". It only exists on the page when the API's `actions.canAssign` says the
 * person may assign.
 *
 * Every change sends both complete new lists, people and groups (the API replaces the old
 * ones with them), so adding somebody sends everyone already assigned plus the new person.
 */
export function AssignControl({
  ticket,
  assignableUsers,
  assignableGroups,
  currentUserId,
}: AssignControlProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';
  // The message about the people or groups themselves is more helpful than the API's
  // general "The request contains invalid fields.", so it comes first.
  const error =
    result?.fieldErrors.assigneeIds ?? result?.fieldErrors.groupIds ?? result?.generalError;
  // The person and the group chosen in the dropdowns, '' while none is.
  const [chosenId, setChosenId] = useState('');
  const [chosenGroupId, setChosenGroupId] = useState('');

  const { assignees, groups } = ticket;
  const assigneeIds = assignees.map((person) => person.id);
  const groupIds = groups.map((group) => group.id);
  // Only people and groups that aren't assigned yet can be added. (A deactivated assignee
  // or group is missing from the options, but still shows below as assigned.)
  const addable = assignableUsers.filter((person) => !assigneeIds.includes(person.id));
  const addableGroups = assignableGroups.filter((group) => !groupIds.includes(group.id));
  // Once work has started somebody stays responsible (the API refuses two empty lists), so
  // the last person or group can't be removed then. People and groups count together.
  const keepsLast = ticket.status !== 'NEW' && assignees.length + groups.length === 1;
  const offerAssignToMe = !assigneeIds.includes(currentUserId);

  // Sends the new lists to the page's action: one `assigneeId` field per person and one
  // `groupId` field per group (a form field can appear several times).
  function save(people: number[], groupList: number[]) {
    const formData = new FormData();
    formData.append('intent', 'assign');
    for (const id of people) formData.append('assigneeId', String(id));
    for (const id of groupList) formData.append('groupId', String(id));
    void fetcher.submit(formData, { method: 'post' });
  }

  function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosenId !== '') save([...assigneeIds, Number(chosenId)], groupIds);
  }

  return (
    <form className={styles.control} aria-label="Assign ticket" onSubmit={handleAdd}>
      {error && <FormError>{error}</FormError>}

      <p id="assignees-label" className={styles.heading}>
        Assignees
      </p>
      {assignees.length > 0 && (
        <ul aria-labelledby="assignees-label" className={styles.chips}>
          {assignees.map((person) => (
            <li
              key={person.id}
              className={keepsLast ? `${styles.chip} ${styles.fixed}` : styles.chip}
            >
              <UserName user={person} />
              {!keepsLast && (
                <button
                  type="button"
                  aria-label={`Remove ${person.fullName}`}
                  title={`Remove ${person.fullName}`}
                  className={styles.remove}
                  disabled={saving}
                  onClick={() =>
                    save(
                      assigneeIds.filter((id) => id !== person.id),
                      groupIds,
                    )
                  }
                >
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* Each group as a small box: its name, and the people in it right now underneath
          (they count as assignees for as long as they are in the group). */}
      {groups.length > 0 && (
        <ul aria-label="Assigned groups" className={styles.groups}>
          {groups.map((group) => (
            <li key={group.id} className={styles.group}>
              <div className={styles.groupHeader}>
                <span className={styles.groupName}>{group.name}</span>
                {!group.isActive && <Badge>inactive</Badge>}
                {!keepsLast && (
                  <button
                    type="button"
                    aria-label={`Remove ${group.name}`}
                    title={`Remove ${group.name}`}
                    className={styles.remove}
                    disabled={saving}
                    onClick={() =>
                      save(
                        assigneeIds,
                        groupIds.filter((id) => id !== group.id),
                      )
                    }
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                )}
              </div>
              <p className={styles.members}>
                {group.members.length > 0
                  ? joinNodes(
                      group.members.map((member) => <UserName key={member.id} user={member} />),
                    )
                  : 'No members yet'}
              </p>
            </li>
          ))}
        </ul>
      )}
      {assignees.length === 0 && groups.length === 0 && (
        <p className={styles.empty}>Nobody is assigned yet.</p>
      )}
      {keepsLast && (
        <p className={styles.hint}>
          A ticket that is being worked on needs at least one assignee. Add somebody else to hand it
          over.
        </p>
      )}

      {(addable.length > 0 || offerAssignToMe || addableGroups.length > 0) && (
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
                onClick={() => save([...assigneeIds, currentUserId], groupIds)}
              >
                Assign to me
              </Button>
            </div>
          )}
          {addableGroups.length > 0 && (
            <>
              <Select
                id="assign-group"
                label="Add a group"
                value={chosenGroupId}
                onChange={(event) => setChosenGroupId(event.currentTarget.value)}
              >
                <option value="">Choose a group…</option>
                {addableGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </Select>
              <div className={styles.buttons}>
                {/* Not a submit button: Enter in the form adds the chosen person. */}
                <Button
                  disabled={saving || chosenGroupId === ''}
                  onClick={() => save(assigneeIds, [...groupIds, Number(chosenGroupId)])}
                >
                  Add group
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </form>
  );
}
