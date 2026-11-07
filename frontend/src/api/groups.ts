import { groupOptionSchema, groupSchema } from '@stubbi/shared';
import type {
  AddGroupMemberRequest,
  CreateGroupRequest,
  Group,
  GroupOption,
  UpdateGroupRequest,
} from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the /api/groups endpoints (docs/api-conventions.md, F-21).
// Every change answers with the changed group, in the same shape as the list, and the
// shared Zod schema checks it.

// A request with a JSON body, as the API expects for POST and PATCH.
function sendJson(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/** GET /api/groups: every group, with its members, open requests and `actions` (staff only). */
export function listGroups(): Promise<Group[]> {
  return apiFetch('/groups', groupSchema.array());
}

/** GET /api/groups/options: the active groups as { id, name }, for pickers and @-mentions. */
export function listGroupOptions(): Promise<GroupOption[]> {
  return apiFetch('/groups/options', groupOptionSchema.array());
}

/** POST /api/groups (admins). */
export function createGroup(data: CreateGroupRequest): Promise<Group> {
  return apiFetch('/groups', groupSchema, sendJson('POST', data));
}

/** PATCH /api/groups/:id: rename it, (de)activate it, or both (admins). */
export function updateGroup(id: number, data: UpdateGroupRequest): Promise<Group> {
  return apiFetch(`/groups/${id}`, groupSchema, sendJson('PATCH', data));
}

/** POST /api/groups/:id/members: adds a Support or Admin user directly. */
export function addGroupMember(id: number, data: AddGroupMemberRequest): Promise<Group> {
  return apiFetch(`/groups/${id}/members`, groupSchema, sendJson('POST', data));
}

/** DELETE /api/groups/:id/members/:userId: an admin removes someone, or a member leaves. */
export function removeGroupMember(id: number, userId: number): Promise<Group> {
  return apiFetch(`/groups/${id}/members/${userId}`, groupSchema, { method: 'DELETE' });
}

/** POST /api/groups/:id/join-requests: the current user asks to join. */
export function requestToJoin(id: number): Promise<Group> {
  return apiFetch(`/groups/${id}/join-requests`, groupSchema, { method: 'POST' });
}

/** POST /api/groups/:id/join-requests/:requestId/accept: lets the person in. */
export function acceptJoinRequest(id: number, requestId: number): Promise<Group> {
  return apiFetch(`/groups/${id}/join-requests/${requestId}/accept`, groupSchema, {
    method: 'POST',
  });
}

/**
 * DELETE /api/groups/:id/join-requests/:requestId: the same call declines someone else's
 * request (members, admins) or withdraws the current user's own.
 */
export function declineOrWithdrawJoinRequest(id: number, requestId: number): Promise<Group> {
  return apiFetch(`/groups/${id}/join-requests/${requestId}`, groupSchema, {
    method: 'DELETE',
  });
}
