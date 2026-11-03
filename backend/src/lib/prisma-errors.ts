// Helpers for recognising errors that Prisma throws.
import { Prisma } from '../generated/prisma/client.ts';

/**
 * True when the database refused a write because a unique column already holds that
 * value (Prisma error code P2002), e.g. a second user with the same email.
 *
 * Services catch this instead of looking the value up first: two requests arriving at
 * the same moment could both pass such a look-up, but only one can win the database's
 * unique index.
 */
export function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}
