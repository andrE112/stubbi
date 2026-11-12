import { useFetcher, useLoaderData, useSearchParams } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { DEFAULT_PAGE_SIZE } from '@stubbi/shared';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../api/notifications.ts';
import { requireUser } from '../../auth/guards.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { NotificationList } from '../../components/NotificationList/NotificationList.tsx';
import { Pagination } from '../../components/Pagination/Pagination.tsx';
import styles from './NotificationsPage.module.scss';

// Every role has notifications, so the guard only checks for a login. The page number
// lives in the address (/notifications?page=2), like the other lists.
export async function notificationsLoader({ request }: LoaderFunctionArgs) {
  await requireUser(request);
  const page = Number(new URL(request.url).searchParams.get('page'));
  // Anything that is not a page number ("abc", 0) means the first page.
  return getNotifications(Number.isInteger(page) && page > 0 ? page : 1, DEFAULT_PAGE_SIZE);
}

/** What the action hands back to the button that sent the request. */
export type NotificationsActionResult = { ok: boolean };

/**
 * Marks notifications as read. A hidden `intent` field says which: 'read' (with `id`) for
 * the one that was clicked, 'read-all' for every unread one. The bell in the header sends
 * its requests here too. After an action React Router loads every page's data again, which
 * is what makes the bell's number go down.
 */
export async function notificationsAction({
  request,
}: ActionFunctionArgs): Promise<NotificationsActionResult> {
  const formData = await request.formData();
  try {
    if (formData.get('intent') === 'read-all') {
      await markAllNotificationsRead();
    } else {
      await markNotificationRead(Number(formData.get('id')));
    }
    return { ok: true };
  } catch {
    // Nothing was lost: the notification simply stays unread and can be marked again.
    return { ok: false };
  }
}

/** Every notification of the logged-in person, newest first (F-14). */
export function NotificationsPage() {
  const notifications = useLoaderData<typeof notificationsLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const fetcher = useFetcher<typeof notificationsAction>();

  function changePage(page: number) {
    const next = new URLSearchParams(searchParams);
    if (page > 1) {
      next.set('page', String(page));
    } else {
      next.delete('page');
    }
    setSearchParams(next);
  }

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>Notifications</h1>
        {notifications.unreadCount > 0 && (
          // A fetcher's Form sends the request without leaving the page.
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value="read-all" />
            <Button type="submit" variant="secondary" disabled={fetcher.state !== 'idle'}>
              Mark all as read
            </Button>
          </fetcher.Form>
        )}
      </div>

      {fetcher.data?.ok === false && (
        <FormError>The notifications could not be marked as read. Try again.</FormError>
      )}

      {notifications.total === 0 ? (
        <p className={styles.empty}>
          You have no notifications yet. You will be told here when something happens on your
          tickets.
        </p>
      ) : (
        <>
          <p className={styles.summary}>
            {notifications.unreadCount === 0
              ? 'You have read everything.'
              : `${notifications.unreadCount} unread`}
          </p>
          <div className={styles.card}>
            <NotificationList items={notifications.items} />
          </div>
          <Pagination
            page={notifications.page}
            pageSize={notifications.pageSize}
            total={notifications.total}
            onPageChange={changePage}
          />
        </>
      )}
    </div>
  );
}
