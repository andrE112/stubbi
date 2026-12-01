import { useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { useFetcher } from 'react-router';
import type { GroupOption, TicketDetail, UserOption } from '@stubbi/shared';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Icon } from '../../../components/Icon/Icon.tsx';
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
 * Who works on the ticket, as a bar right under the ticket's title (so taking a ticket or
 * handing it on is one of the first things on the page): everyone assigned and every
 * assigned group (with its current members), each with a button to remove them, then
 * "Assign to me" and "Add". "Add" opens one dropdown with the people and the groups that
 * can still be added. The bar only exists when the API's `actions.canAssign` says the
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
  // Whether the "Add" dropdown is showing, and what is chosen in it: '' while nothing is,
  // otherwise "person:<id>" or "group:<id>" (one dropdown holds both kinds).
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState('');
  const addButtonRef = useRef<HTMLButtonElement>(null);

  const { assignees, groups } = ticket;
  const assigneeIds = assignees.map((person) => person.id);
  const groupIds = groups.map((group) => group.id);
  // Only people and groups that aren't assigned yet can be added. (A deactivated assignee
  // or group is missing from the options, but still shows as assigned.)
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
    const [kind, id] = chosen.split(':');
    if (kind === 'person') save([...assigneeIds, Number(id)], groupIds);
    if (kind === 'group') save(assigneeIds, [...groupIds, Number(id)]);
  }

  // Closing the dropdown puts the focus back on "Add", where the person was before.
  function stopAdding() {
    setAdding(false);
    setChosen('');
    addButtonRef.current?.focus();
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') stopAdding();
  }

  return (
    <form className={styles.control} aria-label="Assign ticket" onSubmit={handleAdd}>
      {error && (
        <div className={styles.full}>
          <FormError>{error}</FormError>
        </div>
      )}

      <div className={styles.assigned}>
        <span id="assignees-label" className={styles.heading}>
          Assignees
        </span>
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
        {/* Each group as a chip with a group icon: its name, and the people in it right now
            (they count as assignees for as long as they are in the group). */}
        {groups.length > 0 && (
          <ul aria-label="Assigned groups" className={styles.chips}>
            {groups.map((group) => (
              <li
                key={group.id}
                className={[styles.chip, styles.groupChip, keepsLast ? styles.fixed : '']
                  .filter(Boolean)
                  .join(' ')}
              >
                <Icon name="groups" size="sm" />
                <span className={styles.groupName}>{group.name}</span>
                {!group.isActive && <Badge>inactive</Badge>}
                <span className={styles.members}>
                  {group.members.length > 0
                    ? joinNodes(
                        group.members.map((member) => <UserName key={member.id} user={member} />),
                      )
                    : 'No members yet'}
                </span>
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
              </li>
            ))}
          </ul>
        )}
        {assignees.length === 0 && groups.length === 0 && (
          <span className={styles.note}>Nobody is assigned yet.</span>
        )}
        {keepsLast && (
          <span className={styles.note}>
            A ticket that is being worked on needs at least one assignee. Add somebody else to hand
            it over.
          </span>
        )}
      </div>

      <div className={styles.tools}>
        {offerAssignToMe && (
          // Secondary, like "Add": the main button of the page stays the one in the actions row.
          <Button
            variant="secondary"
            disabled={saving}
            onClick={() => save([...assigneeIds, currentUserId], groupIds)}
          >
            Assign to me
          </Button>
        )}
        {(addable.length > 0 || addableGroups.length > 0) && (
          // A disclosure button, like "…": it shows the dropdown below and says so.
          <Button
            ref={addButtonRef}
            variant="secondary"
            aria-expanded={adding}
            aria-controls="assign-add-panel"
            onClick={() => (adding ? stopAdding() : setAdding(true))}
          >
            <Icon name="plus" size="sm" />
            Add
          </Button>
        )}
      </div>

      {adding && (
        <div id="assign-add-panel" className={styles.addPanel} onKeyDown={handlePanelKeyDown}>
          <Select
            id="assign-choice"
            label="Person or group"
            value={chosen}
            onChange={(event) => setChosen(event.currentTarget.value)}
            // The dropdown is what the person opened "Add" for, so it gets the focus.
            autoFocus
          >
            <option value="">Choose…</option>
            {addable.length > 0 && (
              <optgroup label="People">
                {addable.map((person) => (
                  <option key={person.id} value={`person:${person.id}`}>
                    {person.fullName}
                  </option>
                ))}
              </optgroup>
            )}
            {addableGroups.length > 0 && (
              <optgroup label="Groups">
                {addableGroups.map((group) => (
                  <option key={group.id} value={`group:${group.id}`}>
                    {group.name}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
          <div className={styles.panelButtons}>
            <Button type="submit" disabled={saving || chosen === ''}>
              Assign
            </Button>
            <Button variant="quiet" onClick={stopAdding}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
