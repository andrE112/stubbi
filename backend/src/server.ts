// Entry point: creates the app and starts listening (docs/architecture.md §5.3).
// If the environment is invalid, importing config.ts throws and Node prints the problems.
import { createApp } from './app.ts';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { logger } from './lib/logger.ts';

const server = createApp().listen(config.port, () => {
  logger.info(`Server listening on http://localhost:${config.port}`);
});

// Stop accepting new connections, then close the database connection, so nothing
// is left half-finished when Docker or the terminal stops the process.
function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down`);
  server.close(() => {
    prisma
      .$disconnect()
      .catch((err: unknown) =>
        logger.error('error disconnecting Prisma', {
          message: err instanceof Error ? err.message : String(err),
        }),
      )
      .finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
