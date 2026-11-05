// Who may do what with a group (F-20, docs/vision-and-features.md §8 permissions matrix).
//
// Pure functions, like tickets.policy.ts: they only look at the group and the person, never
// at the database, so every rule can be tested with a simple table. The service calls them
// before it changes anything, and `groupActions` tells the Groups page which buttons to show.
import type { GroupActions } from '@stubbi/shared';
import { isStaff } from '../tickets/ticket-status.ts';
import type { Actor } from '../tickets/ticket-status.ts';

/** The parts of a group the rules look at, seen from one person. */
export type GroupForRules = {
  isActive: boolean;
  /** Is the person a member of this group? */
  isMember: boolean;
  /** Has the person an open request to join this group? */
  hasOpenRequest: boolean;
};

/** Renaming, activating and deactivating a group: admins only. */
export function canEditGroup(actor: Actor): boolean {
  return actor.role === 'ADMIN';
}

/** Adding someone directly: admins, and the group's members while the group is active. */
export function canAddMembers(group: GroupForRules, actor: Actor): boolean {
  return actor.role === 'ADMIN' || (group.isMember && group.isActive);
}

/** Removing any member: admins. (Everyone may leave themselves, see canLeave.) */
export function canRemoveMembers(actor: Actor): boolean {
  return actor.role === 'ADMIN';
}

/** Leaving the group: its members, also while it is deactivated. */
export function canLeave(group: GroupForRules): boolean {
  return group.isMember;
}

/** Asking to join: Support/Admin users who aren't in the active group and haven't asked yet. */
export function canRequestToJoin(group: GroupForRules, actor: Actor): boolean {
  return isStaff(actor.role) && !group.isMember && group.isActive && !group.hasOpenRequest;
}

/** Withdrawing one's own open request. */
export function canWithdrawRequest(group: GroupForRules): boolean {
  return group.hasOpenRequest;
}

/** Accepting or declining other people's requests: admins and the group's members. */
export function canAnswerRequests(group: GroupForRules, actor: Actor): boolean {
  return actor.role === 'ADMIN' || group.isMember;
}

/** Everything this person may do with this group, for the Groups page. */
export function groupActions(group: GroupForRules, actor: Actor): GroupActions {
  return {
    canEdit: canEditGroup(actor),
    canAddMembers: canAddMembers(group, actor),
    canRemoveMembers: canRemoveMembers(actor),
    canLeave: canLeave(group),
    canRequestToJoin: canRequestToJoin(group, actor),
    canWithdrawRequest: canWithdrawRequest(group),
    canAnswerRequests: canAnswerRequests(group, actor),
  };
}
