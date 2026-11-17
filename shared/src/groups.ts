import { z } from 'zod';
import { idSchema } from './ids.ts';
import { personSchema } from './tickets.ts';

// Request and response shapes for /api/groups: teams of Support/Admin users (F-21,
// docs/vision-and-features.md). Admins create and manage groups; Support can ask to
// join one, and the group's members or an admin let them in.

export const groupNameSchema = z
  .string()
  .trim()
  .min(2, 'Enter a group name.')
  .max(50, 'The name may be at most 50 characters long.')
  // Control characters are invisible and PostgreSQL refuses the NUL byte (as for categories).
  .refine((name) => !/\p{Cc}/u.test(name), 'The name contains characters that are not allowed.');

/** An open request to join a group. Accepted, declined or withdrawn ones are gone. */
export const groupJoinRequestSchema = z.object({
  id: idSchema,
  user: personSchema,
  createdAt: z.string(),
});
export type GroupJoinRequest = z.infer<typeof groupJoinRequestSchema>;

/**
 * What the current user may do with this group. Worked out by the API from its rules,
 * so the page only shows the matching buttons (like a ticket's `actions`).
 */
export const groupActionsSchema = z.object({
  /** Rename the group, activate or deactivate it: admins. */
  canEdit: z.boolean(),
  /** Add a Support/Admin user directly: admins, and members while the group is active. */
  canAddMembers: z.boolean(),
  /** Remove any member: admins. (Everyone may leave themselves, see canLeave.) */
  canRemoveMembers: z.boolean(),
  /** Leave the group: members. */
  canLeave: z.boolean(),
  /** Ask to join: Support/Admin users who aren't members, while the group is active. */
  canRequestToJoin: z.boolean(),
  /** Withdraw the current user's own open request. */
  canWithdrawRequest: z.boolean(),
  /** Accept or decline other people's requests: admins and members. */
  canAnswerRequests: z.boolean(),
});
export type GroupActions = z.infer<typeof groupActionsSchema>;

/** One group as the Groups page shows it. */
export const groupSchema = z.object({
  id: idSchema,
  name: z.string(),
  isActive: z.boolean(),
  /** Sorted by name. */
  members: z.array(personSchema),
  /** Open requests, oldest first. Only filled in for people who may answer them. */
  joinRequests: z.array(groupJoinRequestSchema),
  /** The current user's own open request to join, if there is one. */
  myJoinRequestId: idSchema.nullable(),
  /** The group's queue (F-24): its active tickets that no person has taken yet. */
  queueSize: z.number().int().nonnegative(),
  actions: groupActionsSchema,
});
export type Group = z.infer<typeof groupSchema>;

/** An active group for a picker or for @-mentions: just its id and name. */
export const groupOptionSchema = z.object({ id: idSchema, name: z.string() });
export type GroupOption = z.infer<typeof groupOptionSchema>;

export const createGroupRequestSchema = z.object({
  name: groupNameSchema,
});
export type CreateGroupRequest = z.infer<typeof createGroupRequestSchema>;

/** An admin may rename a group, deactivate or reactivate it, or both. */
export const updateGroupRequestSchema = z
  .object({
    name: groupNameSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Change at least one field.',
  });
export type UpdateGroupRequest = z.infer<typeof updateGroupRequestSchema>;

/** POST /api/groups/:id/members: adds one active Support/Admin user. */
export const addGroupMemberRequestSchema = z.object({
  userId: idSchema,
});
export type AddGroupMemberRequest = z.infer<typeof addGroupMemberRequestSchema>;
