// The single Prisma client instance, shared by every module (ADR-005).
// PrismaPg is the "adapter" that lets Prisma talk to PostgreSQL through the `pg` driver.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.ts';
import { config } from './config.ts';

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.databaseUrl }),
});
