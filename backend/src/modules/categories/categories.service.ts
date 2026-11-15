// Business rules for ticket categories (F-05). Anyone logged in may list them; only
// admins create or change them (the routes check that).
import type { Category, CreateCategoryRequest, Role, UpdateCategoryRequest } from '@stubbi/shared';
import { isStaff } from '../tickets/ticket-status.ts';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.ts';
import { isUniqueConstraintError } from '../../lib/prisma-errors.ts';
import type { Category as DbCategory } from '../../generated/prisma/client.ts';

const NAME_TAKEN = 'A category with this name already exists.';

// Every category is read with its team's name (F-24).
const withTeam = { team: { select: { id: true, name: true } } } as const;
type CategoryRow = DbCategory & { team: { id: number; name: string } | null };

/**
 * Turns a database row into what the API sends. The team is a working tool of Support and
 * Admin (requesters only ever see the groups on their own tickets), so it goes to them only.
 */
export function toCategory(category: CategoryRow, role: Role): Category {
  return {
    id: category.id,
    name: category.name,
    isActive: category.isActive,
    team: isStaff(role) ? category.team : null,
  };
}

/**
 * A team for a category must be an existing, active group; one that is already the
 * category's team may stay after it was deactivated, like an assigned group on a ticket.
 */
async function checkTeam(teamId: number | null | undefined, currentId?: number | null) {
  if (teamId === undefined || teamId === null || teamId === currentId) return;
  const group = await prisma.group.findUnique({ where: { id: teamId } });
  if (!group || !group.isActive) {
    throw new ValidationError('The request contains invalid fields.', [
      { path: 'teamId', message: 'Choose an active group.' },
    ]);
  }
}

/**
 * All categories sorted by name. Deactivated ones can't be chosen for new tickets, so
 * they are only included when Support or an admin asks for them: an admin to manage
 * them, Support to filter the ticket list by them (older tickets keep their category).
 */
export async function listCategories(role: Role, includeInactive: boolean): Promise<Category[]> {
  const showInactive = isStaff(role) && includeInactive;

  const categories = await prisma.category.findMany({
    where: showInactive ? {} : { isActive: true },
    orderBy: { name: 'asc' },
    include: withTeam,
  });

  return categories.map((category) => toCategory(category, role));
}

/**
 * Refuses a name another category already uses, ignoring upper and lower case:
 * "Hardware" and "hardware" would look like a mistake in the category list.
 * The database's unique index only catches exact repeats, so this check comes first.
 */
async function ensureNameIsFree(name: string, exceptId?: number): Promise<void> {
  const clash = await prisma.category.findFirst({
    where: {
      name: { equals: name, mode: 'insensitive' },
      id: exceptId ? { not: exceptId } : undefined,
    },
    select: { id: true },
  });
  if (clash) throw new ConflictError(NAME_TAKEN);
}

export async function createCategory(
  actorId: number,
  input: CreateCategoryRequest,
): Promise<Category> {
  await ensureNameIsFree(input.name);
  await checkTeam(input.teamId);

  let category: CategoryRow;
  try {
    category = await prisma.category.create({
      data: { name: input.name, teamId: input.teamId ?? null },
      include: withTeam,
    });
  } catch (err: unknown) {
    // `name` is unique in the database, so the database decides whether it is taken.
    if (isUniqueConstraintError(err)) throw new ConflictError(NAME_TAKEN);
    throw err;
  }

  await recordAudit({
    actorId,
    action: 'CATEGORY_CREATED',
    entityType: 'Category',
    entityId: category.id,
    details: { name: category.name, teamId: category.teamId },
  });

  return toCategory(category, 'ADMIN');
}

// The fields an admin may change, used to work out which ones actually changed.
const EDITABLE_FIELDS = ['name', 'isActive', 'teamId'] as const;

/** Renames a category and/or activates or deactivates it. Only sent fields are touched. */
export async function updateCategory(
  actorId: number,
  id: number,
  input: UpdateCategoryRequest,
): Promise<Category> {
  const existing = await prisma.category.findUnique({ where: { id }, include: withTeam });
  if (!existing) throw new NotFoundError('Category not found.');

  // Only real changes are saved and logged.
  const changedFields = EDITABLE_FIELDS.filter(
    (field) => input[field] !== undefined && input[field] !== existing[field],
  );
  if (changedFields.length === 0) return toCategory(existing, 'ADMIN');

  if (input.name !== undefined && changedFields.includes('name')) {
    await ensureNameIsFree(input.name, id);
  }
  await checkTeam(input.teamId, existing.teamId);

  let updated: CategoryRow;
  try {
    updated = await prisma.category.update({
      where: { id },
      data: { name: input.name, isActive: input.isActive, teamId: input.teamId },
      include: withTeam,
    });
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) throw new ConflictError(NAME_TAKEN);
    throw err;
  }

  await recordAudit({
    actorId,
    action: 'CATEGORY_UPDATED',
    entityType: 'Category',
    entityId: id,
    details: { fields: changedFields },
  });

  return toCategory(updated, 'ADMIN');
}
