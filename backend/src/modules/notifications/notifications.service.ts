// A person's own notifications and their email switch (F-14, F-15). Everything here is
// about the logged-in person only: nobody can read or change someone else's
// notifications. Writing notifications happens in notifications.events.ts.
import type {
  Notification,
  NotificationList,
  NotificationListQuery,
  NotificationPreferences,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { NotFoundError } from '../../lib/errors.ts';

/** One page of the person's notifications, newest first, with their unread count. */
export async function listNotifications(
  userId: number,
  query: NotificationListQuery,
): Promise<NotificationList> {
  const { page, pageSize } = query;

  const [total, unreadCount, rows] = await Promise.all([
    prisma.notification.count({ where: { userId } }),
    prisma.notification.count({ where: { userId, readAt: null } }),
    prisma.notification.findMany({
      where: { userId },
      // The id grows with every row, so it also orders notifications of the same moment.
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const items: Notification[] = rows.map((row) => ({
    id: row.id,
    type: row.type,
    message: row.message,
    ticketId: row.ticketId,
    isRead: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
  }));
  return { items, page, pageSize, total, unreadCount };
}

/**
 * Marks one notification as read. Someone else's notification answers 404, exactly like
 * one that doesn't exist. Reading it a second time changes nothing.
 */
export async function markRead(userId: number, id: number): Promise<void> {
  // The user id is part of the condition, so only one's own notification can match.
  const notification = await prisma.notification.findFirst({ where: { id, userId } });
  if (!notification) throw new NotFoundError('Notification not found.');
  if (notification.readAt) return;
  await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
}

/** Marks every unread notification of the person as read. */
export async function markAllRead(userId: number): Promise<void> {
  await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
}

export async function getPreferences(userId: number): Promise<NotificationPreferences> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { emailNotifications: true },
  });
  if (!user) throw new NotFoundError('User not found.');
  return user;
}

export async function setPreferences(
  userId: number,
  input: NotificationPreferences,
): Promise<NotificationPreferences> {
  return prisma.user.update({
    where: { id: userId },
    data: { emailNotifications: input.emailNotifications },
    select: { emailNotifications: true },
  });
}
