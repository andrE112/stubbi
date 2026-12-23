// Reads the audit log for the admins' page (F-28). An entry in the database holds IDs and a
// small JSON object (`details`); this file turns them into names and a sentence, so the page
// only has to show them.
import { z } from 'zod';
import { PRIORITY_LABELS, ROLE_LABELS, roleSchema, slaTargetSchema } from '@stubbi/shared';
import type {
  AuditAction,
  AuditEntityType,
  AuditLogEntry,
  AuditLogQuery,
  AuditSortField,
  Page,
  PaginationQuery,
  SlaTarget,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { escapeLikePattern } from '../../lib/search.ts';
import type { AuditLog, Prisma } from '../../generated/prisma/client.ts';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How Prisma sorts by one column. Entries with the same person or action follow each other
 * from new to old. The id breaks ties, so no entry ever jumps between pages.
 */
function entryOrder(
  sort: AuditSortField,
  order: 'asc' | 'desc',
): Prisma.AuditLogOrderByWithRelationInput[] {
  switch (sort) {
    case 'createdAt':
      return [{ createdAt: order }, { id: order }];
    case 'actor':
      return [{ actor: { fullName: order } }, { createdAt: 'desc' }, { id: 'desc' }];
    case 'action':
      return [{ action: order }, { createdAt: 'desc' }, { id: 'desc' }];
  }
}

/** One page of the log, filtered and sorted by the query (the newest first by default). */
export async function listEntries(
  query: PaginationQuery & AuditLogQuery,
): Promise<Page<AuditLogEntry>> {
  const { page, pageSize, action, q, from, to, sort, order } = query;

  // A filter set to `undefined` is simply left out of the query by Prisma.
  const where: Prisma.AuditLogWhereInput = {
    action,
    actor: q
      ? {
          OR: [
            { fullName: { contains: escapeLikePattern(q), mode: 'insensitive' } },
            { email: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          ],
        }
      : undefined,
    createdAt: {
      gte: from ? new Date(from) : undefined,
      // The last day is included, so everything before the start of the next day counts.
      lt: to ? new Date(Date.parse(to) + ONE_DAY_MS) : undefined,
    },
  };

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { id: true, fullName: true } } },
      orderBy: entryOrder(sort, order),
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const entries = rows.map((row) => ({ ...row, details: readDetails(row.details) }));
  const names = await loadNames(entries);

  return {
    items: entries.map((entry) => ({
      id: entry.id,
      createdAt: entry.createdAt.toISOString(),
      actor: entry.actor,
      // Text columns in the database, but only lib/audit.ts writes them, with these types.
      action: entry.action as AuditAction,
      subject: {
        type: entry.entityType as AuditEntityType,
        id: entry.entityId,
        name: subjectName(entry, names),
      },
      note: describe(entry, names),
    })),
    page,
    pageSize,
    total,
  };
}

// ---------------------------------------------------------------------------
// The details of an entry
// ---------------------------------------------------------------------------

const targetsSchema = z.array(slaTargetSchema).nullable();

// Everything recordAudit() is given as `details` anywhere in the app. Each action fills in
// only some of these.
const detailsSchema = z
  .object({
    title: z.string(),
    name: z.string(),
    category: z.string(),
    email: z.string(),
    role: roleSchema,
    kind: z.enum(['NEW_ACCOUNT', 'ADMIN_RESET', 'FORGOTTEN']),
    how: z.enum(['added', 'request', 'left', 'removed', 'roleChanged']),
    userId: z.number(),
    fields: z.array(z.string()),
    before: targetsSchema,
    after: targetsSchema,
  })
  .partial();
type Details = z.infer<typeof detailsSchema>;
type Entry = Omit<AuditLog, 'details'> & { details: Details };

/** Reads the JSON column. Details that don't look as expected must not break the page. */
function readDetails(json: Prisma.JsonValue): Details {
  const parsed = detailsSchema.safeParse(json);
  return parsed.success ? parsed.data : {};
}

// ---------------------------------------------------------------------------
// Names for the IDs
// ---------------------------------------------------------------------------

type Names = {
  users: Map<number, string>;
  categories: Map<number, string>;
  groups: Map<number, string>;
};

/** Looks up the names of all people, categories and groups on the page, one query for each. */
async function loadNames(entries: Entry[]): Promise<Names> {
  const idsOf = (type: AuditEntityType) =>
    entries.filter((entry) => entry.entityType === type).map((entry) => entry.entityId);
  // Entries about group members also name a person in their details.
  const memberIds = entries.flatMap((entry) => entry.details.userId ?? []);

  const [users, categories, groups] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: [...idsOf('User'), ...memberIds] } },
      select: { id: true, fullName: true },
    }),
    prisma.category.findMany({
      where: { id: { in: idsOf('Category') } },
      select: { id: true, name: true },
    }),
    prisma.group.findMany({
      where: { id: { in: idsOf('Group') } },
      select: { id: true, name: true },
    }),
  ]);
  return {
    users: new Map(users.map((user) => [user.id, user.fullName])),
    categories: new Map(categories.map((category) => [category.id, category.name])),
    groups: new Map(groups.map((group) => [group.id, group.name])),
  };
}

/** The name of what an entry is about: today's name, else the one noted in the entry. */
function subjectName({ entityType, entityId, details }: Entry, names: Names): string | null {
  switch (entityType as AuditEntityType) {
    case 'User':
      return names.users.get(entityId) ?? null;
    case 'Category':
      return names.categories.get(entityId) ?? details.category ?? details.name ?? null;
    case 'Group':
      return names.groups.get(entityId) ?? details.name ?? null;
    // Written down only when they are deleted, so the title is all that is left.
    case 'Ticket':
    case 'Article':
      return details.title ?? null;
    case 'SlaTarget':
      return null;
  }
}

// ---------------------------------------------------------------------------
// The note: the details in words
// ---------------------------------------------------------------------------

const FIELD_LABELS: Record<string, string> = {
  fullName: 'name',
  isActive: 'active or deactivated',
  teamId: 'team',
};

const LINK_NOTES: Record<NonNullable<Details['kind']>, string> = {
  NEW_ACCOUNT: 'For a new account',
  ADMIN_RESET: "After an admin's reset",
  FORGOTTEN: 'After "Forgot your password?"',
};

const MEMBER_NOTES: Record<NonNullable<Details['how']>, string> = {
  added: 'added directly',
  request: 'asked to join',
  left: 'left the group',
  removed: 'taken out',
  roleChanged: 'became a requester',
};

function describe({ action, details }: Entry, names: Names): string | null {
  switch (action as AuditAction) {
    case 'USER_CREATED':
      return (
        [details.email, details.role && ROLE_LABELS[details.role]].filter(Boolean).join(', ') ||
        null
      );
    case 'USER_UPDATED':
    case 'CATEGORY_UPDATED':
    case 'GROUP_UPDATED': {
      const fields = (details.fields ?? []).map((field) => FIELD_LABELS[field] ?? field);
      return fields.length > 0 ? `Changed: ${fields.join(', ')}` : null;
    }
    case 'PASSWORD_SET_WITH_LINK':
      return details.kind ? LINK_NOTES[details.kind] : null;
    case 'GROUP_MEMBER_ADDED':
    case 'GROUP_MEMBER_REMOVED': {
      if (details.userId === undefined) return null;
      const member = names.users.get(details.userId) ?? `Deleted account ${details.userId}`;
      return details.how ? `${member} (${MEMBER_NOTES[details.how]})` : member;
    }
    case 'SLA_TARGETS_UPDATED':
      return describeSlaChange(details.before, details.after);
    default:
      return null;
  }
}

/** Minutes for people: "45 min", "8 h", "3 days". Exact, because it says what was set. */
export function formatMinutes(minutes: number): string {
  if (minutes % (24 * 60) === 0) {
    const days = minutes / (24 * 60);
    return `${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
}

/** Which times changed, e.g. "Urgent: first response 1 h → 2 h". */
function describeSlaChange(
  before: SlaTarget[] | null | undefined,
  after: SlaTarget[] | null | undefined,
): string | null {
  if (before === undefined || after === undefined) return null;
  // null = the category has no times of its own (ADR-013).
  if (after === null) return 'Back to the default times';
  if (before === null) return 'Got times of its own';

  const changes = after.flatMap((target) => {
    const old = before.find((row) => row.priority === target.priority);
    if (!old) return [];
    const parts = [];
    if (old.responseMinutes !== target.responseMinutes) {
      parts.push(
        `first response ${formatMinutes(old.responseMinutes)} → ${formatMinutes(target.responseMinutes)}`,
      );
    }
    if (old.resolutionMinutes !== target.resolutionMinutes) {
      parts.push(
        `solution ${formatMinutes(old.resolutionMinutes)} → ${formatMinutes(target.resolutionMinutes)}`,
      );
    }
    return parts.length > 0 ? [`${PRIORITY_LABELS[target.priority]}: ${parts.join(', ')}`] : [];
  });
  return changes.length > 0 ? changes.join('; ') : 'Saved without changing a time';
}
