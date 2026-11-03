// Configuration for the Prisma CLI: `prisma generate`, `prisma migrate`, `prisma studio` (ADR-005).
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// In development, read backend/.env. In Docker and CI the variables are set by the environment.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // Runs after `prisma migrate dev`/`reset`, and via `npm run db:seed`.
    seed: 'node prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
