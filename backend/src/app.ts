// Builds the Express app: middleware + routes (docs/architecture.md §5.2, §5.3).
// Kept separate from server.ts (which calls .listen()) so tests can create the app
// and start it on a random port instead of the real one.
import express, { Router } from 'express';
import helmet from 'helmet';
import { requestLogger } from './middleware/request-logger.ts';
import { notFoundHandler, errorHandler } from './middleware/error-handler.ts';
import { healthRouter } from './modules/health/health.routes.ts';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  // One router collects every module's routes; more modules add their router here later.
  const apiRouter = Router();
  apiRouter.use(healthRouter);
  app.use('/api', apiRouter);

  // Runs for any /api request no module router matched.
  app.use('/api', notFoundHandler);
  // Must be registered last: Express only treats a 4-argument function as error middleware.
  app.use(errorHandler);

  return app;
}
