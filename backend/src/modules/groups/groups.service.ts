// Business rules for groups: teams of Support/Admin users (F-21, docs/vision-and-features.md).
// Admins create, rename and (de)activate groups. Support/Admin users ask to join; the group's
// members or an admin accept or decline. Members add people directly and leave.
//
// Every function that changes a group follows the same order:
//   1. load the group (404 if it doesn't exist),
//   2. check the rules from groups.policy.ts (403, 409 or 400),
//   3. write the change, in a transaction when it touches more than one table,
//   4. write the audit entry and return the group as GET /groups shows it to the caller.
import type {
  CreateGroupRequest,
  Group,
  GroupOption,
  Role,
  UpdateGroupRequest,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.ts';
import { isUniqueConstraintError } from '../../lib/prisma-errors.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { isStaff } from '../tickets/ticket-status.ts';
import { WAITING_TO_BE_TAKEN } from '../tickets/tickets.service.ts';
import type { Actor } from '../tickets/ticket-status.ts';
import {
  canAddMembers,
  canAnswerRequests,
  canRemoveMembers,
  groupActions,
} from './groups.policy.ts';
import type { GroupForRules } from './groups.policy.ts';

const NAME_TAKEN = 'A group with this name already exists.';
const GROUP_NOT_FOUND = 'Group not found.';
const REQUEST_NOT_FOUND = 'Join request not found.';

// ---------------------------------------------------------------------------
// Reading a group from the database and shaping it for the API
// ---------------------------------------------------------------------------

// Only id and name of a person: never an email or a password hash.
const personFields = { select: { id: true, fullName: true } } as const;

// The members sorted by name (the user id decides between two people with the same name),
// and the open requests oldest first.
const groupInclude = {
  members: {
    orderBy: [{ user: { fullName: 'asc' } }, { userId: 'asc' }],
    select: { user: personFields },
  },
  joinRequests: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, createdAt: true, user: personFields },
  },
  // The queue (F-24): the group's active tickets that no person has taken yet.
  _count: {
    select: {
      tickets: {
        where: { ticket: WAITING_TO_BE_TAKEN },
      },
    },
  },
} satisfies Prisma.GroupInclude;

type GroupRow = Prisma.GroupGetPayload<{ include: typeof groupInclude }>;

/** What the rules need to know about this group, seen from this person. */
function rulesView(group: GroupRow, actor: Actor): GroupForRules {
  return {
    isActive: group.isActive,
    isMember: group.members.some((member) => member.user.id === actor.userId),
    hasOpenRequest: group.joinRequests.some((request) => request.user.id === actor.userId),
  };
}

function toGroup(group: GroupRow, actor: Actor): Group {
  const forRules = rulesView(group, actor);
  const myRequest = group.joinRequests.find((request) => request.user.id === actor.userId);
  return {
    id: group.id,
    name: group.name,
    isActive: group.isActive,
    members: group.members.map((member) => member.user),
    // Other people's requests are only shown to those who may answer them.
    joinRequests: canAnswerRequests(forRules, actor)
      ? group.joinRequests.map((request) => ({
          id: request.id,
          user: request.user,
          // Dates travel as ISO 8601 strings (docs/api-conventions.md §1).
          createdAt: request.createdAt.toISOString(),
        }))
      : [],
    myJoinRequestId: myRequest?.id ?? null,
    queueSize: group._count.tickets,
    actions: groupActions(forRules, actor),
  };
}

/** Loads one group with its members and requests, or answers 404. */
const ALREADY_MEMBER = 'This person is already a member of this group.';

async function loadGroupRow(id: number): Promise<GroupRow> {
  const group = await prisma.group.findUnique({ where: { id }, include: groupInclude });
  if (!group) throw new NotFoundError(GROUP_NOT_FOUND);
  return group;
}

/** The group as GET /groups shows it to this person. */
async function loadGroup(id: number, actor: Actor): Promise<Group> {
  return toGroup(await loadGroupRow(id), actor);
}

/** Only active Support and Admin users can be in a group. */
function mayBeInGroups(user: { role: Role; isActive: boolean }): boolean {
  return isStaff(user.role) && user.isActive;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/** Every group, deactivated ones too, sorted by name. Support and Admin only (the route checks). */
export async function listGroups(actor: Actor): Promise<Group[]> {
  const groups = await prisma.group.findMany({ include: groupInclude, orderBy: { name: 'asc' } });
  return groups.map((group) => toGroup(group, actor));
}

/** Active groups as choices for @-mentions and the assign picker. Anyone logged in. */
export async function listGroupOptions(): Promise<GroupOption[]> {
  return prisma.group.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
}

// ---------------------------------------------------------------------------
// Create and edit (admins only; the routes check the role)
// ---------------------------------------------------------------------------

/**
 * Refuses a name another group already uses, ignoring upper and lower case, as for
 * categories. The database's unique index only catches exact repeats, so this comes first.
 */
async function ensureNameIsFree(name: string, exceptId?: number): Promise<void> {
  const clash = await prisma.group.findFirst({
    where: {
      name: { equals: name, mode: 'insensitive' },
      id: exceptId ? { not: exceptId } : undefined,
    },
    select: { id: true },
  });
  if (clash) throw new ConflictError(NAME_TAKEN);
}

export async function createGroup(actor: Actor, input: CreateGroupRequest): Promise<Group> {
  await ensureNameIsFree(input.name);

  let id: number;
  try {
    ({ id } = await prisma.group.create({ data: { name: input.name }, select: { id: true } }));
  } catch (err: unknown) {
    // Two admins creating the same name at the same moment: the unique index decides.
    if (isUniqueConstraintError(err)) throw new ConflictError(NAME_TAKEN);
    throw err;
  }

  await recordAudit({
    actorId: actor.userId,
    action: 'GROUP_CREATED',
    entityType: 'Group',
    entityId: id,
    details: { name: input.name },
  });

  return loadGroup(id, actor);
}

// The fields an admin may change, used to work out which ones actually changed.
const EDITABLE_FIELDS = ['name', 'isActive'] as const;

/**
 * Renames a group and/or activates or deactivates it. Only real changes are saved.
 * Nobody can join a deactivated group, so deactivating also drops its open requests,
 * in the same transaction.
 */
export async function updateGroup(
  actor: Actor,
  id: number,
  input: UpdateGroupRequest,
): Promise<Group> {
  const existing = await loadGroupRow(id);

  const changedFields = EDITABLE_FIELDS.filter(
    (field) => input[field] !== undefined && input[field] !== existing[field],
  );
  if (changedFields.length === 0) return toGroup(existing, actor);

  if (input.name !== undefined && changedFields.includes('name')) {
    await ensureNameIsFree(input.name, id);
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.group.update({
        where: { id },
        data: { name: input.name, isActive: input.isActive },
      });
      if (input.isActive === false) {
        await tx.groupJoinRequest.deleteMany({ where: { groupId: id } });
      }
    });
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) throw new ConflictError(NAME_TAKEN);
    throw err;
  }

  await recordAudit({
    actorId: actor.userId,
    action: 'GROUP_UPDATED',
    entityType: 'Group',
    entityId: id,
    details: { fields: changedFields },
  });

  return loadGroup(id, actor);
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

/**
 * How someone came into or left a group, written into the audit entry:
 * added directly, through an accepted request, left themselves, removed by an admin,
 * or removed because their role became Requester (users.service.ts).
 */
type MembershipChange = 'added' | 'request' | 'left' | 'removed' | 'roleChanged';

/** Writes the audit entry for one member added to or removed from a group. */
export function recordMembershipChange(
  actorId: number,
  groupId: number,
  userId: number,
  how: MembershipChange,
): Promise<void> {
  const joined = how === 'added' || how === 'request';
  return recordAudit({
    actorId,
    action: joined ? 'GROUP_MEMBER_ADDED' : 'GROUP_MEMBER_REMOVED',
    entityType: 'Group',
    entityId: groupId,
    details: { userId, how },
  });
}

/**
 * Adds an active Support/Admin user to the group directly: admins always, members while the
 * group is active. If that person had asked to join, their request is answered with it.
 */
export async function addMember(actor: Actor, groupId: number, userId: number): Promise<Group> {
  const group = await loadGroupRow(groupId);
  if (!canAddMembers(rulesView(group, actor), actor)) {
    throw new ForbiddenError('Only admins and members of an active group can add people to it.');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, isActive: true },
  });
  if (!user || !mayBeInGroups(user)) {
    throw new ValidationError('The request contains invalid fields.', [
      { path: 'userId', message: 'Choose an active Support or Admin user.' },
    ]);
  }
  const alreadyMember = group.members.some((member) => member.user.id === userId);
  if (alreadyMember) throw new ConflictError(ALREADY_MEMBER);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.groupMember.create({ data: { groupId, userId } });
      await tx.groupJoinRequest.deleteMany({ where: { groupId, userId } });
    });
  } catch (err: unknown) {
    // Someone else added them a moment ago: the pair (group, user) is the table's key.
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(ALREADY_MEMBER);
    }
    throw err;
  }

  await recordMembershipChange(actor.userId, groupId, userId, 'added');
  return loadGroup(groupId, actor);
}

/** An admin removes any member; anyone else may only remove themselves (leave). */
export async function removeMember(actor: Actor, groupId: number, userId: number): Promise<Group> {
  // Only whether the group exists matters here; the full group is loaded once at the end.
  const exists = await prisma.group.findUnique({ where: { id: groupId }, select: { id: true } });
  if (!exists) throw new NotFoundError(GROUP_NOT_FOUND);

  const leaves = userId === actor.userId;
  if (!leaves && !canRemoveMembers(actor)) {
    throw new ForbiddenError('Only admins can remove other members.');
  }

  // deleteMany answers with how many rows it deleted, so "not a member" needs no extra look-up.
  const { count } = await prisma.groupMember.deleteMany({ where: { groupId, userId } });
  if (count === 0) throw new NotFoundError('Member not found.');

  await recordMembershipChange(actor.userId, groupId, userId, leaves ? 'left' : 'removed');
  return loadGroup(groupId, actor);
}

// ---------------------------------------------------------------------------
// Join requests
// ---------------------------------------------------------------------------

const ALREADY_ASKED = 'You have already asked to join this group.';

/** A Support/Admin user asks to join an active group they aren't in (the route checks the role). */
export async function requestToJoin(actor: Actor, groupId: number): Promise<Group> {
  const group = await loadGroupRow(groupId);
  const forRules = rulesView(group, actor);

  if (forRules.isMember) throw new ConflictError('You are already a member of this group.');
  if (!group.isActive) throw new ConflictError('This group is deactivated: nobody can join it.');
  if (forRules.hasOpenRequest) throw new ConflictError(ALREADY_ASKED);

  try {
    await prisma.groupJoinRequest.create({ data: { groupId, userId: actor.userId } });
  } catch (err: unknown) {
    // Two clicks at the same moment: one open request per person and group (unique index).
    if (isUniqueConstraintError(err)) throw new ConflictError(ALREADY_ASKED);
    throw err;
  }

  return loadGroup(groupId, actor);
}

/** Loads an open request of this group, or answers 404 (also for a request of another group). */
async function loadRequest(groupId: number, requestId: number) {
  const request = await prisma.groupJoinRequest.findUnique({
    where: { id: requestId },
    include: { user: { select: { role: true, isActive: true } } },
  });
  if (!request || request.groupId !== groupId) throw new NotFoundError(REQUEST_NOT_FOUND);
  return request;
}

/**
 * An admin or a member accepts a request: the person becomes a member and the request is
 * deleted, together. Someone who can no longer be in a group (deactivated, or now a
 * requester) is not let in: their request is deleted and the answer is 409.
 */
export async function acceptRequest(
  actor: Actor,
  groupId: number,
  requestId: number,
): Promise<Group> {
  const group = await loadGroupRow(groupId);
  if (!canAnswerRequests(rulesView(group, actor), actor)) {
    throw new ForbiddenError('Only admins and members of the group can answer requests.');
  }
  const request = await loadRequest(groupId, requestId);

  if (!mayBeInGroups(request.user)) {
    await prisma.groupJoinRequest.deleteMany({ where: { id: requestId } });
    throw new ConflictError(
      'This person is no longer an active Support or Admin user. Their request was removed.',
    );
  }

  try {
    await prisma.$transaction(async (tx) => {
      // If someone answered the request a moment ago, it is gone: nothing more to do.
      const { count } = await tx.groupJoinRequest.deleteMany({ where: { id: requestId } });
      if (count === 0) throw new NotFoundError(REQUEST_NOT_FOUND);
      await tx.groupMember.create({ data: { groupId, userId: request.userId } });
    });
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(ALREADY_MEMBER);
    }
    throw err;
  }

  await recordMembershipChange(actor.userId, groupId, request.userId, 'request');
  return loadGroup(groupId, actor);
}

/**
 * Removes a request: declined by an admin or a member of the group, or withdrawn by the
 * person who asked. Only open requests are stored, so either way it is simply deleted.
 */
export async function deleteRequest(
  actor: Actor,
  groupId: number,
  requestId: number,
): Promise<Group> {
  const group = await loadGroupRow(groupId);
  const request = await loadRequest(groupId, requestId);

  const isOwnRequest = request.userId === actor.userId;
  if (!isOwnRequest && !canAnswerRequests(rulesView(group, actor), actor)) {
    throw new ForbiddenError('Only admins and members of the group can decline requests.');
  }

  const { count } = await prisma.groupJoinRequest.deleteMany({ where: { id: requestId } });
  if (count === 0) throw new NotFoundError(REQUEST_NOT_FOUND);

  return loadGroup(groupId, actor);
}
