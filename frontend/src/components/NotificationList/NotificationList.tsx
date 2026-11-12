import { Link, useFetcher } from 'react-router';
import type { Notification } from '@stubbi/shared';
import { formatDateTime, formatTimeAgo } from '../../tickets/format.ts';
import styles from './NotificationList.module.scss';

type NotificationListProps = {
  items: Notification[];
  /** Called when one is clicked, e.g. so the bell's panel can close. */
  onOpen?: () => void;
};

/**
 * Notifications as a list of links (F-14), used by the bell's panel and the Notifications
 * page. Each one opens its ticket; an unread one is marked as read on the way.
 */
export function NotificationList({ items, onOpen }: NotificationListProps) {
  // A fetcher sends a form to a route's action without leaving the page. Here it tells
  // the /notifications action to mark one as read; afterwards React Router loads the
  // page's data again by itself, so the bell's number goes down.
  const fetcher = useFetcher();

  function handleOpen(notification: Notification) {
    if (!notification.isRead) {
      void fetcher.submit(
        { intent: 'read', id: String(notification.id) },
        { method: 'post', action: '/notifications' },
      );
    }
    onOpen?.();
  }

  return (
    <ul className={styles.list}>
      {items.map((notification) => (
        <li key={notification.id}>
          <Link
            to={`/tickets/${notification.ticketId}`}
            className={notification.isRead ? styles.item : `${styles.item} ${styles.unread}`}
            onClick={() => handleOpen(notification)}
          >
            {/* The dot marks an unread one for the eye; the hidden word does for a screen reader. */}
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.text}>
              {!notification.isRead && <span className={styles.hidden}>Unread: </span>}
              <span className={styles.message}>{notification.message}</span>
              <time
                className={styles.time}
                dateTime={notification.createdAt}
                title={formatDateTime(notification.createdAt)}
              >
                {formatTimeAgo(notification.createdAt)}
              </time>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
