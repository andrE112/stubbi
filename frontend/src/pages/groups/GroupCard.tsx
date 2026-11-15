import { useState } from 'react';
import type { FormEvent } from 'react';
import { useFetcher } from 'react-router';
import type { Group, UserOption } from '@stubbi/shared';
import { Badge } from '../../components/Badge/Badge.tsx';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { Select } from '../../components/Select/Select.tsx';
import { formatDate } from '../../tickets/format.ts';
import type { groupsAction } from './groupsAction.ts';
import { RenameGroupDialog } from './RenameGroupDialog.tsx';
import styles from './GroupCard.module.scss';
import { UserName } from '../../components/UserName/UserName.tsx';

type GroupCardProps = {
  group: Group;
  /** The active Support and Admin users, for the "Add a member" dropdown. */
  staff: UserOption[];
  currentUserId: number;
};

/**
 * One group on the Groups page: its name, members, open requests to join, and the buttons
 * its `actions` allow for the person looking at it. Every button posts to the page's
 * action (groupsAction.ts) with its own `intent`; afterwards the page loads the groups again.
 */
export function GroupCard({ group, staff, currentUserId }: GroupCardProps) {
  // One fetcher for the buttons of this group, so an error shows next to the group it is about.
  const fetcher = useFetcher<typeof groupsAction>();
  const busy = fetcher.state !== 'idle';
  const [renaming, setRenaming] = useState(false);
  const { actions } = group;

  const headingId = `group-${group.id}-heading`;
  const membersId = `group-${group.id}-members`;
  const requestsId = `group-${group.id}-requests`;
  const memberIds = group.members.map((member) => member.id);
  // Only people who aren't in the group yet can be added.
  const addable = staff.filter((person) => !memberIds.includes(person.id));

  // Sends one button's request: the intent, the group, and whatever else it needs.
  function send(intent: string, fields: Record<string, string> = {}) {
    void fetcher.submit({ intent, id: String(group.id), ...fields }, { method: 'post' });
  }

  return (
    // A <section> with a name is a "region" for screen readers, so each group can be found
    // by its name.
    <section className={styles.card} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h2 id={headingId} className={styles.name}>
          {group.name}
        </h2>
        {!group.isActive && <Badge>Inactive</Badge>}
        {actions.canEdit && (
          <div className={styles.headerActions}>
            <Button
              variant="secondary"
              aria-label={`Rename ${group.name}`}
              onClick={() => setRenaming(true)}
            >
              Rename
            </Button>
            <Button
              variant="secondary"
              aria-label={`${group.isActive ? 'Deactivate' : 'Activate'} ${group.name}`}
              disabled={busy}
              onClick={() => send('set-active', { isActive: String(!group.isActive) })}
            >
              {group.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </div>
        )}
      </div>

      {/* F-24: the group's tickets waiting for someone to take them. */}
      <p className={styles.queue}>
        {group.queueSize === 0
          ? 'Queue: nothing waiting'
          : `Queue: ${group.queueSize} ${group.queueSize === 1 ? 'ticket' : 'tickets'} waiting to be taken`}
      </p>

      {fetcher.data?.generalError && <FormError>{fetcher.data.generalError}</FormError>}

      <h3 id={membersId} className={styles.subheading}>
        Members
      </h3>
      {group.members.length > 0 ? (
        <ul aria-labelledby={membersId} className={styles.list}>
          {group.members.map((member) => {
            const isMe = member.id === currentUserId;
            return (
              <li key={member.id} className={styles.row}>
                <span>
                  <UserName user={member} />
                  {isMe && <span className={styles.muted}> (you)</span>}
                </span>
                {isMe && actions.canLeave && (
                  <Button
                    variant="secondary"
                    aria-label={`Leave ${group.name}`}
                    disabled={busy}
                    onClick={() => send('remove-member', { userId: String(member.id) })}
                  >
                    Leave
                  </Button>
                )}
                {!isMe && actions.canRemoveMembers && (
                  <Button
                    variant="secondary"
                    aria-label={`Remove ${member.fullName}`}
                    disabled={busy}
                    onClick={() => send('remove-member', { userId: String(member.id) })}
                  >
                    Remove
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.muted}>No members yet.</p>
      )}

      {actions.canAddMembers && addable.length > 0 && (
        // A new list of members builds a fresh form, with an empty dropdown again.
        <AddMemberForm key={memberIds.join(',')} group={group} addable={addable} />
      )}

      {actions.canAnswerRequests && group.joinRequests.length > 0 && (
        <>
          <h3 id={requestsId} className={styles.subheading}>
            Requests to join
          </h3>
          <ul aria-labelledby={requestsId} className={styles.list}>
            {group.joinRequests.map((joinRequest) => (
              <li key={joinRequest.id} className={styles.row}>
                <span>
                  <UserName user={joinRequest.user} />
                  <span className={styles.muted}>
                    {' '}
                    · asked on {formatDate(joinRequest.createdAt)}
                  </span>
                </span>
                <span className={styles.buttons}>
                  <Button
                    aria-label={`Accept ${joinRequest.user.fullName}`}
                    disabled={busy}
                    onClick={() => send('accept-request', { requestId: String(joinRequest.id) })}
                  >
                    Accept
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={`Decline ${joinRequest.user.fullName}`}
                    disabled={busy}
                    onClick={() => send('decline-request', { requestId: String(joinRequest.id) })}
                  >
                    Decline
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {actions.canRequestToJoin && (
        <div className={styles.footer}>
          <Button disabled={busy} onClick={() => send('request-to-join')}>
            Ask to join
          </Button>
        </div>
      )}
      {actions.canWithdrawRequest && group.myJoinRequestId !== null && (
        <div className={styles.footer}>
          <span className={styles.muted}>Request sent</span>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => send('decline-request', { requestId: String(group.myJoinRequestId) })}
          >
            Withdraw
          </Button>
        </div>
      )}

      {renaming && <RenameGroupDialog group={group} onClose={() => setRenaming(false)} />}
    </section>
  );
}

/** The dropdown of people who can be added to the group, with its "Add" button. */
function AddMemberForm({ group, addable }: { group: Group; addable: UserOption[] }) {
  // A fetcher of its own: its error shows next to the dropdown.
  const fetcher = useFetcher<typeof groupsAction>();
  // The person chosen in the dropdown, '' while nobody is.
  const [chosenId, setChosenId] = useState('');
  const saving = fetcher.state !== 'idle';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosenId === '') return;
    void fetcher.submit(
      { intent: 'add-member', id: String(group.id), userId: chosenId },
      { method: 'post' },
    );
  }

  return (
    <form
      className={styles.addForm}
      aria-label={`Add a member to ${group.name}`}
      onSubmit={handleSubmit}
    >
      {fetcher.data?.generalError && <FormError>{fetcher.data.generalError}</FormError>}
      <div className={styles.addRow}>
        <Select
          id={`group-${group.id}-add-member`}
          label="Add a member"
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
        <div className={styles.addButton}>
          <Button type="submit" disabled={saving || chosenId === ''}>
            Add
          </Button>
        </div>
      </div>
    </form>
  );
}
