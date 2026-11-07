// /groups endpoints (F-21, docs/api-conventions.md §2). The routes check the login and the
// role, read the request and hand it to the service, which holds the remaining rules
// (e.g. "members may add people to an active group").
import { Router } from 'express';
import type { AddGroupMemberRequest, CreateGroupRequest, UpdateGroupRequest } from '@stubbi/shared';
import {
  addGroupMemberRequestSchema,
  createGroupRequestSchema,
  updateGroupRequestSchema,
} from '@stubbi/shared';
import { parseIdParam } from '../../lib/params.ts';
import { requireAuth, requirePasswordChanged, requireRole } from '../../middleware/require-auth.ts';
import { validate } from '../../middleware/validate.ts';
import * as groupsService from './groups.service.ts';

export const groupsRouter = Router();

// The same order as everywhere: 401, then PASSWORD_CHANGE_REQUIRED, then the role check.
const loggedIn = [requireAuth, requirePasswordChanged];
// Requesters are never in a group, so only the list of names (for @-mentions) is open to them.
const staffOnly = [...loggedIn, requireRole('SUPPORT', 'ADMIN')];
const adminOnly = [...loggedIn, requireRole('ADMIN')];

// Registered before the routes with `:id`, so "options" is never read as a group id.
groupsRouter.get('/groups/options', ...loggedIn, async (_req, res) => {
  res.status(200).json(await groupsService.listGroupOptions());
});

groupsRouter.get('/groups', ...staffOnly, async (req, res) => {
  // Not paginated: there are only a handful of groups (like categories).
  res.status(200).json(await groupsService.listGroups(req.auth!));
});

groupsRouter.post('/groups', ...adminOnly, validate(createGroupRequestSchema), async (req, res) => {
  const input = req.body as CreateGroupRequest;
  res.status(201).json(await groupsService.createGroup(req.auth!, input));
});

groupsRouter.patch(
  '/groups/:id',
  ...adminOnly,
  validate(updateGroupRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Group');
    const input = req.body as UpdateGroupRequest;
    res.status(200).json(await groupsService.updateGroup(req.auth!, id, input));
  },
);

groupsRouter.post(
  '/groups/:id/members',
  ...staffOnly,
  validate(addGroupMemberRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Group');
    const { userId } = req.body as AddGroupMemberRequest;
    res.status(200).json(await groupsService.addMember(req.auth!, id, userId));
  },
);

groupsRouter.delete('/groups/:id/members/:userId', ...staffOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Group');
  const userId = parseIdParam(req.params.userId, 'Member');
  res.status(200).json(await groupsService.removeMember(req.auth!, id, userId));
});

groupsRouter.post('/groups/:id/join-requests', ...staffOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Group');
  res.status(201).json(await groupsService.requestToJoin(req.auth!, id));
});

groupsRouter.post('/groups/:id/join-requests/:requestId/accept', ...staffOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Group');
  const requestId = parseIdParam(req.params.requestId, 'Join request');
  res.status(200).json(await groupsService.acceptRequest(req.auth!, id, requestId));
});

// Declining someone's request and withdrawing one's own are the same: the request is deleted.
groupsRouter.delete('/groups/:id/join-requests/:requestId', ...staffOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Group');
  const requestId = parseIdParam(req.params.requestId, 'Join request');
  res.status(200).json(await groupsService.deleteRequest(req.auth!, id, requestId));
});
