import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Link } from 'react-router';
import type { UserListItem } from '@stubbi/shared';
import { ROLE_LABELS } from '../../../auth/roles.ts';
import { Avatar } from '../../../components/Avatar/Avatar.tsx';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { Icon } from '../../../components/Icon/Icon.tsx';
import { formatDate, formatDateTime, formatTimeAgoInSentence } from '../../../tickets/format.ts';
import styles from './UserPanel.module.scss';

/** What the panel's buttons ask the page to do; the page opens the matching dialog. */
export type UserAction =
  'edit' | 'reset-password' | 'reset-two-factor' | 'end-sessions' | 'toggle-active';

type UserPanelProps = {
  user: UserListItem;
  /** The admin looking at their own account: no reset of their own two-factor login, and
   *  no ending their own sessions (that is *Log out*). */
  isSelf: boolean;
  /** Deactivating or reactivating is on its way. */
  busy: boolean;
  onAction: (action: UserAction) => void;
  onClose: () => void;
};

/**
 * One person's details and everything an admin can do with the account (F-04, F-27): a
 * panel that slides in from the right when their row is clicked, while the list stays in
 * view. It is not a dialog: the rest of the page still works, and Escape or the close
 * button puts it away. When it opens, the focus moves to the person's name in it.
 */
export function UserPanel({ user, isSelf, busy, onAction, onClose }: UserPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new person in the panel: their name gets the focus, so keyboard and screen-reader
  // users land on what just opened.
  useEffect(() => {
    headingRef.current?.focus();
  }, [user.id]);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') onClose();
  }

  return (
    <section
      id="user-panel"
      className={styles.panel}
      aria-labelledby="user-panel-name"
      onKeyDown={handleKeyDown}
    >
      <div className={styles.header}>
        <Avatar name={user.fullName} id={user.id} />
        <div className={styles.who}>
          <h2 id="user-panel-name" ref={headingRef} tabIndex={-1} className={styles.name}>
            {user.fullName}
          </h2>
          <p className={styles.email}>{user.email}</p>
        </div>
        <button
          type="button"
          className={styles.close}
          onClick={onClose}
          aria-label="Close"
          title="Close"
        >
          <Icon name="close" />
        </button>
      </div>

      <dl className={styles.facts}>
        <dt>Online</dt>
        <dd>
          <Presence user={user} />
        </dd>
        <dt>Role</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
        <dt>Account</dt>
        <dd>
          <Badge tone={user.isActive ? 'success' : 'neutral'}>
            {user.isActive ? 'Active' : 'Deactivated'}
          </Badge>
        </dd>
        <dt>Two-factor login</dt>
        <dd>{user.twoFactorEnabled ? 'On' : 'Off'}</dd>
        <dt>Joined</dt>
        <dd>{formatDate(user.createdAt)}</dd>
      </dl>

      <Link to={`/users/${user.id}`} className={styles.statistics}>
        View statistics
        <Icon name="arrowRight" size="sm" />
      </Link>

      {/* The aria-labels add the person's name, so a screen reader user hears "Edit Ada
          Lovelace", the same as the buttons said when they were in the list. */}
      <div className={styles.actions} role="group" aria-label="Actions">
        <Button
          variant="secondary"
          aria-label={`Edit ${user.fullName}`}
          onClick={() => onAction('edit')}
        >
          Edit
        </Button>
        <Button
          variant="secondary"
          aria-label={`Reset password of ${user.fullName}`}
          onClick={() => onAction('reset-password')}
        >
          Reset password
        </Button>
        {/* Lost phone (ADR-010): never one's own, another admin does that. */}
        {user.twoFactorEnabled && !isSelf && (
          <Button
            variant="secondary"
            aria-label={`Reset two-factor login of ${user.fullName}`}
            onClick={() => onAction('reset-two-factor')}
          >
            Reset two-factor
          </Button>
        )}
        {!isSelf && (
          <Button
            variant="secondary"
            aria-label={`End all sessions of ${user.fullName}`}
            onClick={() => onAction('end-sessions')}
          >
            End all sessions
          </Button>
        )}
        <Button
          variant="secondary"
          aria-label={`${user.isActive ? 'Deactivate' : 'Reactivate'} ${user.fullName}`}
          disabled={busy}
          onClick={() => onAction('toggle-active')}
          className={user.isActive ? styles.danger : undefined}
        >
          {user.isActive ? 'Deactivate' : 'Reactivate'}
        </Button>
      </div>
    </section>
  );
}

/**
 * Online now (a green dot), or offline with when they were last active (F-27). The exact
 * time is in the tooltip. The words always say it too, so it never depends on the colour.
 */
export function Presence({ user }: { user: UserListItem }) {
  if (user.isOnline) {
    return (
      <span className={styles.presence}>
        <span className={`${styles.dot} ${styles.online}`} aria-hidden="true" />
        Online
      </span>
    );
  }
  return (
    <span
      className={styles.presence}
      title={user.lastActiveAt ? formatDateTime(user.lastActiveAt) : undefined}
    >
      <span className={styles.dot} aria-hidden="true" />
      {user.lastActiveAt
        ? `Offline, active ${formatTimeAgoInSentence(user.lastActiveAt)}`
        : 'Never logged in'}
    </span>
  );
}
