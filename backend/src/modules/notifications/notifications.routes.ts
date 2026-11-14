// /notifications endpoints (F-14, F-15, docs/api-conventions.md §2). Every role has
// notifications, and each person only ever reaches their own: the service takes the user
// id from the access token, never from the request.
import { Router } from 'express';
import type { NotificationListQuery, NotificationPreferences } from '@stubbi/shared';
import { notificationListQuerySchema, notificationPreferencesSchema } from '@stubbi/shared';
import { parseIdParam } from '../../lib/params.ts';
import { requireAuth, requirePasswordChanged } from '../../middleware/require-auth.ts';
import { validate, validateQuery } from '../../middleware/validate.ts';
import * as notificationsService from './notifications.service.ts';
import { openStream } from './notifications.stream.ts';

export const notificationsRouter = Router();

const loggedIn = [requireAuth, requirePasswordChanged];

notificationsRouter.get(
  '/notifications',
  ...loggedIn,
  validateQuery(notificationListQuerySchema),
  async (req, res) => {
    const query = res.locals.query as NotificationListQuery;
    res.status(200).json(await notificationsService.listNotifications(req.auth!.userId, query));
  },
);

// The live stream (ADR-009): the response stays open, and the server writes an event on it
// whenever something changes for this person. It passes the same login checks as every
// other endpoint, with the access token in the Authorization header.
notificationsRouter.get('/notifications/stream', ...loggedIn, (req, res) => {
  openStream(req.auth!, res);
});

// "read-all" and "preferences" are fixed words, so they are registered before ":id".
notificationsRouter.post('/notifications/read-all', ...loggedIn, async (req, res) => {
  await notificationsService.markAllRead(req.auth!.userId);
  res.status(204).end();
});

notificationsRouter.get('/notifications/preferences', ...loggedIn, async (req, res) => {
  res.status(200).json(await notificationsService.getPreferences(req.auth!.userId));
});

// PUT because the body is the complete new set of preferences.
notificationsRouter.put(
  '/notifications/preferences',
  ...loggedIn,
  validate(notificationPreferencesSchema),
  async (req, res) => {
    const input = req.body as NotificationPreferences;
    res.status(200).json(await notificationsService.setPreferences(req.auth!.userId, input));
  },
);

notificationsRouter.post('/notifications/:id/read', ...loggedIn, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Notification');
  await notificationsService.markRead(req.auth!.userId, id);
  res.status(204).end();
});
