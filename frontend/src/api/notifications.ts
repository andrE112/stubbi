import { notificationListSchema, notificationPreferencesSchema } from '@stubbi/shared';
import type { NotificationList, NotificationPreferences } from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the /api/notifications endpoints (F-14, F-15, docs/api-conventions.md).
// Everything is about the logged-in person's own notifications.

/** GET /api/notifications: one page, newest first, with the unread count for the bell. */
export function getNotifications(page: number, pageSize: number): Promise<NotificationList> {
  return apiFetch(`/notifications?page=${page}&pageSize=${pageSize}`, notificationListSchema);
}

// These two answer 204 with no body, so there is nothing to parse.
const noContent = { parse: () => undefined };

/** POST /api/notifications/:id/read. */
export function markNotificationRead(id: number): Promise<void> {
  return apiFetch<void>(`/notifications/${id}/read`, noContent, { method: 'POST' });
}

/** POST /api/notifications/read-all. */
export function markAllNotificationsRead(): Promise<void> {
  return apiFetch<void>('/notifications/read-all', noContent, { method: 'POST' });
}

/** GET /api/notifications/preferences: the email switch on the profile page. */
export function getNotificationPreferences(): Promise<NotificationPreferences> {
  return apiFetch('/notifications/preferences', notificationPreferencesSchema);
}

/** PUT /api/notifications/preferences. */
export function setNotificationPreferences(
  preferences: NotificationPreferences,
): Promise<NotificationPreferences> {
  return apiFetch('/notifications/preferences', notificationPreferencesSchema, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preferences),
  });
}
