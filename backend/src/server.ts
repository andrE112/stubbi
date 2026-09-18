// Entry point: creates the app and starts listening (docs/architecture.md §5.3).
//
// config.ts validates the environment as soon as it's imported and throws if it's
// invalid. Everything below is loaded with a dynamic import() inside main() so that
// failure becomes a rejected promise we can catch here, instead of Node crashing
// with a raw stack trace before we get a chance to print a clean message and exit.
async function main() {
  const { config } = await import('./config.ts');
  const { createApp } = await import('./app.ts');
  const { prisma } = await import('./db.ts');
  const { logger } = await import('./lib/logger.ts');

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
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
