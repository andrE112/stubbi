// Entry point: creates the app and starts listening (docs/architecture.md §5.3).
// If the environment is invalid, importing config.ts throws and Node prints the problems.
import { createApp } from './app.ts';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { logger } from './lib/logger.ts';
import { deleteExpiredRefreshTokens } from './lib/tokens.ts';
import { closeAllStreams } from './modules/notifications/notifications.stream.ts';
import { closeStaleResolvedTickets } from './modules/tickets/tickets.service.ts';

const server = createApp().listen(config.port, config.host, () => {
  logger.info(`Server listening on http://${config.host}:${config.port}`);
});

// Housekeeping (ADR-006 "Cleanup"): expired and revoked refresh tokens are of no use
// to anyone, so drop them once an hour instead of letting the table grow forever.
const ONE_HOUR_MS = 60 * 60 * 1000;
const cleanupTimer = setInterval(() => {
  deleteExpiredRefreshTokens()
    .then((count) => logger.info('deleted expired refresh tokens', { count }))
    .catch((err: unknown) =>
      logger.error('failed to delete expired refresh tokens', {
        message: err instanceof Error ? err.message : String(err),
      }),
    );
}, ONE_HOUR_MS);
// unref() lets Node exit on its own (e.g. in tests) instead of this timer keeping
// the process alive forever.
cleanupTimer.unref();

// Resolved tickets the requester neither confirms nor reopens are closed by the system
// after AUTO_CLOSE_AFTER_DAYS days (docs/vision-and-features.md §5). Checked once right
// away, so a server that was off for a while catches up, and then once an hour.
function autoCloseTickets() {
  closeStaleResolvedTickets()
    .then((count) => {
      if (count > 0) logger.info('closed resolved tickets automatically', { count });
    })
    .catch((err: unknown) =>
      logger.error('failed to close resolved tickets automatically', {
        message: err instanceof Error ? err.message : String(err),
      }),
    );
}
autoCloseTickets();
const autoCloseTimer = setInterval(autoCloseTickets, ONE_HOUR_MS);
autoCloseTimer.unref();

// Stop accepting new connections, then close the database connection, so nothing
// is left half-finished when Docker or the terminal stops the process.
function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down`);
  // The live streams stay open by design; end them, or the server would never finish closing.
  closeAllStreams();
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
