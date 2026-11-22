import { useEffect, useId, useRef, useState } from 'react';
import { Link, useFetcher } from 'react-router';
import type { NotificationList as NotificationListData } from '@stubbi/shared';
import { NotificationList } from '../NotificationList/NotificationList.tsx';
import styles from './NotificationBell.module.scss';

type NotificationBellProps = {
  /** The newest notifications and the unread count, or null if they couldn't be loaded. */
  notifications: NotificationListData | null;
};

/**
 * The bell in the header (F-14): a number for the unread notifications, and a small panel
 * with the newest ones under it. The panel closes with Escape, with a click anywhere else,
 * or when a notification is opened.
 */
export function NotificationBell({ notifications }: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  // A ref points at a real element on the page, here to tell clicks inside from outside.
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // An id that is unique on the page, to connect the button with the panel it opens.
  const panelId = useId();
  // Sends "mark all as read" to the /notifications action (see NotificationList.tsx),
  // which answers { ok: true } or { ok: false }.
  const fetcher = useFetcher<{ ok: boolean }>();
  const markAllFailed = fetcher.state === 'idle' && fetcher.data?.ok === false;

  const unread = notifications?.unreadCount ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';

  // What a screen reader says when a new notification arrives (live updates, F-14). The
  // button's name changes too, but a screen reader only reads that when the bell is
  // focused. `seenUnread` is the count from the last render: when the count goes up, the
  // sentence is set; when it goes down (something was read), it is emptied, so the next
  // rise is a change again and gets announced. (Updating state while rendering, when a
  // value from the parent changed, is React's recommended way for this; see
  // PictureViewer.tsx for the same pattern.)
  const [seenUnread, setSeenUnread] = useState(unread);
  const [announcement, setAnnouncement] = useState('');
  if (unread !== seenUnread) {
    setSeenUnread(unread);
    setAnnouncement(
      unread > seenUnread
        ? `New notification. You have ${unread} unread ${unread === 1 ? 'notification' : 'notifications'}.`
        : '',
    );
  }

  // While the panel is open, listen on the whole page for a click outside it and for the
  // Escape key. The function returned from the effect removes the listeners again.
  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      // Back to the bell, so a keyboard user isn't left on a button that just vanished.
      buttonRef.current?.focus();
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function markAllRead() {
    void fetcher.submit({ intent: 'read-all' }, { method: 'post', action: '/notifications' });
  }

  return (
    <div className={styles.container} ref={containerRef}>
      {/* A "live region": a screen reader reads out whatever text appears in it, politely
          (after what it is saying now). It must be on the page all the time, even while
          empty: a region that appears together with its text is often not read at all. */}
      <p role="status" className={styles.srOnly}>
        {announcement}
      </p>
      <button
        type="button"
        ref={buttonRef}
        className={styles.button}
        onClick={() => setOpen(!open)}
        aria-label={label}
        title={label}
        // Tells a screen reader that this button shows and hides something, and what.
        aria-expanded={open}
        aria-controls={panelId}
      >
        <BellIcon />
        {unread > 0 && (
          <span className={styles.count} aria-hidden="true">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <section id={panelId} className={styles.panel} aria-label="Notifications">
          <div className={styles.panelHeader}>
            <h2 className={styles.title}>Notifications</h2>
            {unread > 0 && (
              <button type="button" className={styles.textButton} onClick={markAllRead}>
                Mark all as read
              </button>
            )}
          </div>

          {markAllFailed && (
            <p className={styles.failed} role="alert">
              The notifications could not be marked as read. Try again.
            </p>
          )}

          {notifications === null ? (
            <p className={styles.empty}>Your notifications could not be loaded.</p>
          ) : notifications.items.length === 0 ? (
            <p className={styles.empty}>No notifications yet.</p>
          ) : (
            <div className={styles.scroll}>
              <NotificationList items={notifications.items} onOpen={() => setOpen(false)} />
            </div>
          )}

          <Link to="/notifications" className={styles.seeAll} onClick={() => setOpen(false)}>
            See all notifications
          </Link>
        </section>
      )}
    </div>
  );
}

// A line icon in the text colour, like the theme switch's sun and moon. aria-hidden: the
// button's label already says what it is.
function BellIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}
