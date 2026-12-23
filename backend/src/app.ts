// Builds the Express app: middleware + routes (docs/architecture.md Â§5.2, Â§5.3).
// Kept separate from server.ts (which calls .listen()) so tests can create the app
// and start it on a random port instead of the real one.
import express, { Router } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { requestLogger } from './middleware/request-logger.ts';
import { notFoundHandler, errorHandler } from './middleware/error-handler.ts';
import { originCheck } from './middleware/origin-check.ts';
import { healthRouter } from './modules/health/health.routes.ts';
import { authRouter } from './modules/auth/auth.routes.ts';
import { usersRouter } from './modules/users/users.routes.ts';
import { statsRouter } from './modules/stats/stats.routes.ts';
import { categoriesRouter } from './modules/categories/categories.routes.ts';
import { groupsRouter } from './modules/groups/groups.routes.ts';
import { ticketsRouter } from './modules/tickets/tickets.routes.ts';
import { attachmentsRouter } from './modules/attachments/attachments.routes.ts';
import { notificationsRouter } from './modules/notifications/notifications.routes.ts';
import { reportsRouter } from './modules/reports/reports.routes.ts';
import { slaRouter } from './modules/sla/sla.routes.ts';
import { articlesRouter } from './modules/articles/articles.routes.ts';
import { auditRouter } from './modules/audit/audit.routes.ts';
import { registerNotificationListeners } from './modules/notifications/notifications.events.ts';

export function createApp() {
  const app = express();

  // The notifications module starts listening to what the tickets module announces
  // (lib/events.ts), so the right people are told about a change.
  registerNotificationListeners();

  // One proxy stands in front of the backend: nginx in the demo, the Vite dev server in
  // development. Without this every request would seem to come from the proxy, so the
  // login limit "per IP address" would be one counter for everybody. With it, req.ip is
  // the address the proxy reports (X-Forwarded-For). Only one proxy is trusted, so a
  // browser can't fake its address by sending the header itself.
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(requestLogger);

  // One router collects every module's routes; more modules add their router here later.
  const apiRouter = Router();
  apiRouter.use(healthRouter);
  // originCheck only inspects POST/PATCH/DELETE under /auth, so it's mounted for the
  // whole API router without affecting other modules' GET requests.
  apiRouter.use('/auth', originCheck);
  apiRouter.use(authRouter);
  apiRouter.use(usersRouter);
  apiRouter.use(statsRouter);
  apiRouter.use(categoriesRouter);
  apiRouter.use(groupsRouter);
  apiRouter.use(ticketsRouter);
  apiRouter.use(attachmentsRouter);
  apiRouter.use(notificationsRouter);
  apiRouter.use(reportsRouter);
  apiRouter.use(slaRouter);
  apiRouter.use(articlesRouter);
  apiRouter.use(auditRouter);
  app.use('/api', apiRouter);

  // Runs for any /api request no module router matched.
  app.use('/api', notFoundHandler);
  // Must be registered last: Express only treats a 4-argument function as error middleware.
  app.use(errorHandler);

  return app;
}
