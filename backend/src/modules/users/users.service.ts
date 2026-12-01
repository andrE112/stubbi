// Business rules for managing user accounts (F-04, ADR-007, docs/vision-and-features.md §3).
// Only admins reach this code; the routes check that. Everything here decides whether a
// change is allowed, performs it and writes the audit entry.
import type {
  CreateUserRequest,
  Page,
  PaginationQuery,
  Role,
  TemporaryPasswordResponse,
  UpdateUserRequest,
  User,
  UserListQuery,
  UserSortField,
  UserOption,
  UserListItem,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import { ConflictError, ForbiddenError, NotFoundError } from '../../lib/errors.ts';
import { generateTemporaryPassword, hashPassword } from '../../lib/password.ts';
import { isUniqueConstraintError } from '../../lib/prisma-errors.ts';
import { escapeLikePattern } from '../../lib/search.ts';
import { revokeAllTokensForUser } from '../../lib/tokens.ts';
import { recordMembershipChange } from '../groups/groups.service.ts';
import { onlineUserIds } from '../notifications/notifications.stream.ts';
import type { Prisma, User as DbUser } from '../../generated/prisma/client.ts';

const EMAIL_TAKEN = 'A user with this email address already exists.';

/** Turns a database row into what the API sends. Leaves out the password hash. */
export function toUser(user: DbUser): User {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    twoFactorEnabled: user.totpEnabledAt !== null,
    // Dates travel as ISO 8601 strings (docs/api-conventions.md §1).
    createdAt: user.createdAt.toISOString(),
  };
}

/**
 * How Prisma sorts by one column of the user list. "Status" ascending shows active
 * accounts first, as the list reads "Active" before "Inactive", so it is turned around.
 */
function userOrder(
  sort: UserSortField,
  order: 'asc' | 'desc',
): Prisma.UserOrderByWithRelationInput {
  switch (sort) {
    case 'name':
      return { fullName: order };
    case 'status':
      return { isActive: order === 'asc' ? 'desc' : 'asc' };
    default:
      return { [sort]: order };
  }
}

/** One page of users, filtered and sorted by the query (by full name unless asked otherwise). */
export async function listUsers(
  query: PaginationQuery & UserListQuery,
): Promise<Page<UserListItem>> {
  const { page, pageSize, q, role, isActive, sort, order } = query;

  // A filter set to `undefined` is simply left out of the query by Prisma.
  const where: Prisma.UserWhereInput = {
    role,
    isActive,
    // `mode: 'insensitive'` ignores upper/lower case. An empty `q` means "no search".
    OR: q
      ? [
          { fullName: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { email: { contains: escapeLikePattern(q), mode: 'insensitive' } },
        ]
      : undefined,
  };

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      // The id breaks ties, so users with the same value never jump between pages.
      orderBy: [userOrder(sort, order), { id: order }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  // F-27: who is online now, and when each was last active (their newest session token:
  // one is made at login and at every refresh, about every 10 minutes while the app is open).
  const online = onlineUserIds();
  const lastTokens = await prisma.refreshToken.groupBy({
    by: ['userId'],
    where: { userId: { in: users.map((user) => user.id) } },
    _max: { createdAt: true },
  });
  const lastActive = new Map(lastTokens.map((row) => [row.userId, row._max.createdAt]));

  return {
    items: users.map((user) => ({
      ...toUser(user),
      isOnline: online.has(user.id),
      lastActiveAt: lastActive.get(user.id)?.toISOString() ?? null,
    })),
    page,
    pageSize,
    total,
  };
}

/**
 * Ends every session of another user (F-27), e.g. a lost laptop or a shared computer left
 * logged in: their refresh tokens are revoked, so no page of theirs can renew its access.
 * As with a deactivation, a page they still have open stops working when its short-lived
 * access token runs out, within ACCESS_TOKEN_MINUTES (10 by default; ADR-006).
 * Not for oneself: that is what *Log out* is for.
 */
export async function endSessions(actorId: number, id: number): Promise<void> {
  if (actorId === id) {
    throw new ForbiddenError("You can't end your own sessions here. Log out instead.");
  }
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('User not found.');

  await revokeAllTokensForUser(id);
  await recordAudit({ actorId, action: 'USER_SESSIONS_ENDED', entityType: 'User', entityId: id });
}

/**
 * Active users as choices for a dropdown ("assign to", "create on behalf of"), sorted by
 * name. Without `roles` every role is included.
 */
export async function listUserOptions(roles?: Role[]): Promise<UserOption[]> {
  return prisma.user.findMany({
    where: { isActive: true, role: roles && { in: roles } },
    select: { id: true, fullName: true, role: true },
    orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
  });
}

export async function getUser(id: number): Promise<User> {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new NotFoundError('User not found.');
  return toUser(user);
}

/**
 * Creates an account with a generated temporary password. The user has to replace it
 * at the first login (`mustChangePassword`). The password is returned once, for the
 * admin to pass on; only its hash is stored.
 */
export async function createUser(
  actorId: number,
  input: CreateUserRequest,
): Promise<TemporaryPasswordResponse> {
  const temporaryPassword = generateTemporaryPassword();

  let user: DbUser;
  try {
    user = await prisma.user.create({
      data: {
        email: input.email,
        fullName: input.fullName,
        role: input.role,
        passwordHash: hashPassword(temporaryPassword),
        mustChangePassword: true,
      },
    });
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) throw new ConflictError(EMAIL_TAKEN);
    throw err;
  }

  await recordAudit({
    actorId,
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: user.id,
    details: { email: user.email, role: user.role },
  });

  return { user: toUser(user), temporaryPassword };
}

// The fields an admin may change, used to work out which ones actually changed.
const EDITABLE_FIELDS = ['email', 'fullName', 'role', 'isActive'] as const;

/**
 * Changes an account. Only the fields that are sent are touched.
 *
 * Rules that protect against locking everybody out:
 * - an admin can't change their own role or deactivate themselves (another admin can);
 * - the last active admin can't be demoted or deactivated.
 *
 * Changing the role or deactivating ends the user's sessions, because the old role would
 * otherwise stay valid for as long as their refresh token lives. Becoming a requester also
 * removes the user from every group (F-21).
 */
export async function updateUser(
  actorId: number,
  id: number,
  input: UpdateUserRequest,
): Promise<User> {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('User not found.');

  // Only real changes count: a form that sends the unchanged role along is fine.
  const changedFields = EDITABLE_FIELDS.filter(
    (field) => input[field] !== undefined && input[field] !== existing[field],
  );
  if (changedFields.length === 0) return toUser(existing);

  const roleChanges = changedFields.includes('role');
  const deactivates = input.isActive === false && existing.isActive;
  const reactivates = input.isActive === true && !existing.isActive;

  if (id === actorId) {
    if (roleChanges) throw new ConflictError('You cannot change your own role.');
    if (deactivates) throw new ConflictError('You cannot deactivate your own account.');
  }

  if (existing.role === 'ADMIN' && existing.isActive && (roleChanges || deactivates)) {
    // Two admins removing each other within the same few milliseconds could slip past
    // this check. That is accepted: it would need exact timing, and the database can
    // still be repaired by hand.
    const otherActiveAdmins = await prisma.user.count({
      where: { role: 'ADMIN', isActive: true, id: { not: id } },
    });
    if (otherActiveAdmins === 0) {
      throw new ConflictError('The last active admin cannot be demoted or deactivated.');
    }
  }

  // Only Support and Admin users can be in groups (F-21). Someone who becomes a requester
  // leaves all their groups and their open requests to join one are dropped. A deactivated
  // user stays in their groups; they just can't be added to new ones.
  const leavesGroups = roleChanges && input.role === 'REQUESTER';

  let updated: DbUser;
  let leftGroupIds: number[] = [];
  try {
    // One transaction: the new role and the groups it no longer allows are saved together.
    updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          email: input.email,
          fullName: input.fullName,
          role: input.role,
          isActive: input.isActive,
        },
      });
      if (leavesGroups) {
        const memberships = await tx.groupMember.findMany({
          where: { userId: id },
          select: { groupId: true },
          orderBy: { groupId: 'asc' },
        });
        leftGroupIds = memberships.map((membership) => membership.groupId);
        await tx.groupMember.deleteMany({ where: { userId: id } });
        await tx.groupJoinRequest.deleteMany({ where: { userId: id } });
      }
      return user;
    });
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) throw new ConflictError(EMAIL_TAKEN);
    throw err;
  }

  if (roleChanges || deactivates) {
    await revokeAllTokensForUser(id);
  }

  // Activating and deactivating have their own audit actions; everything else
  // (name, email, role) is one USER_UPDATED entry listing the field names.
  const otherFields = changedFields.filter((field) => field !== 'isActive');
  if (otherFields.length > 0) {
    await recordAudit({
      actorId,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: id,
      details: { fields: otherFields },
    });
  }
  if (deactivates) {
    await recordAudit({ actorId, action: 'USER_DEACTIVATED', entityType: 'User', entityId: id });
  }
  if (reactivates) {
    await recordAudit({ actorId, action: 'USER_REACTIVATED', entityType: 'User', entityId: id });
  }
  // Every member removed from a group is written down, whoever caused it (F-21).
  for (const groupId of leftGroupIds) {
    await recordMembershipChange(actorId, groupId, id, 'roleChanged');
  }

  return toUser(updated);
}

/**
 * Sets a new temporary password for a user who forgot theirs (there is no reset by
 * email, docs/vision-and-features.md §9). The user must choose their own at the next
 * login, and every session they have ends now.
 */
export async function resetPassword(
  actorId: number,
  id: number,
): Promise<TemporaryPasswordResponse> {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('User not found.');

  const temporaryPassword = generateTemporaryPassword();
  const updated = await prisma.user.update({
    where: { id },
    data: { passwordHash: hashPassword(temporaryPassword), mustChangePassword: true },
  });

  await revokeAllTokensForUser(id);
  // No details: the audit log must never hold a password, and nothing else changed.
  await recordAudit({ actorId, action: 'USER_PASSWORD_RESET', entityType: 'User', entityId: id });

  return { user: toUser(updated), temporaryPassword };
}
