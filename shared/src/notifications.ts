import { z } from 'zod';
import { idSchema } from './ids.ts';
import { pageSchema, paginationQuerySchema } from './pagination.ts';

// Request and response shapes for /api/notifications (F-14, F-15,
// docs/vision-and-features.md "Notifications"). A notification tells one person about
// something that happened on a ticket; the bell in the header and the Notifications page
// show them.

/** What a notification is about. Must match the enum in backend/prisma/schema.prisma. */
export const notificationTypeSchema = z.enum([
  'TICKET_CREATED',
  'ASSIGNED',
  'COMMENT',
  'STATUS_CHANGED',
  'MENTION',
]);
export type NotificationType = z.infer<typeof notificationTypeSchema>;

export const notificationSchema = z.object({
  id: idSchema,
  type: notificationTypeSchema,
  /** The whole sentence, e.g. "Sam Support replied on #42 Printer broken". */
  message: z.string(),
  /** The ticket it is about; clicking the notification opens it. */
  ticketId: idSchema,
  isRead: z.boolean(),
  createdAt: z.string(),
});
export type Notification = z.infer<typeof notificationSchema>;

/** How many notifications the bell's panel shows. */
export const BELL_PAGE_SIZE = 8;

/** `GET /api/notifications?page=1&pageSize=20`, newest first. */
export const notificationListQuerySchema = paginationQuerySchema;
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

/** One page of a person's notifications, plus how many they haven't read (for the bell). */
export const notificationListSchema = pageSchema(notificationSchema).extend({
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

/** The switch on the profile page: also get notifications as emails. */
export const notificationPreferencesSchema = z.object({
  emailNotifications: z.boolean(),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
