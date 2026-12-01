// GET/POST /users, GET/PATCH /users/:id, POST /users/:id/password-reset,
// DELETE /users/:id/two-factor, DELETE /users/:id/sessions: account management for
// admins (F-04, F-27, ADR-010, docs/api-conventions.md §2).
import { Router } from 'express';
import { z } from 'zod';
import type {
  CreateUserRequest,
  PaginationQuery,
  UpdateUserRequest,
  UserListQuery,
} from '@stubbi/shared';
import {
  createUserRequestSchema,
  oneOrMany,
  paginationQuerySchema,
  roleSchema,
  updateUserRequestSchema,
  userListQuerySchema,
} from '@stubbi/shared';
import { parseIdParam } from '../../lib/params.ts';
import { requireAuth, requirePasswordChanged, requireRole } from '../../middleware/require-auth.ts';
import { validate, validateQuery } from '../../middleware/validate.ts';
import * as usersService from './users.service.ts';
import * as twoFactorService from '../auth/two-factor.service.ts';

export const usersRouter = Router();

// Every endpoint here is for admins only. The order matters: first "who are you?"
// (401), then "do you still have to set a new password?" (403 PASSWORD_CHANGE_REQUIRED),
// then "are you an admin?" (403 FORBIDDEN).
const adminOnly = [requireAuth, requirePasswordChanged, requireRole('ADMIN')];

// Support and Admin may read the short list of people for dropdowns (`/users/options`).
const staffOnly = [requireAuth, requirePasswordChanged, requireRole('SUPPORT', 'ADMIN')];

// `?role=SUPPORT` or `?role=SUPPORT&role=ADMIN`: one role or several, always as a list.
const optionsQuerySchema = z.object({ role: oneOrMany(roleSchema) });

// The list's query string is the shared pagination fields plus the user filters.
const listQuerySchema = paginationQuerySchema.extend(userListQuerySchema.shape);

usersRouter.get('/users', ...adminOnly, validateQuery(listQuerySchema), async (_req, res) => {
  const query = res.locals.query as PaginationQuery & UserListQuery;
  res.status(200).json(await usersService.listUsers(query));
});

// Registered before `/users/:id`, otherwise Express would read "options" as an ID.
usersRouter.get(
  '/users/options',
  ...staffOnly,
  validateQuery(optionsQuerySchema),
  async (_req, res) => {
    const { role } = res.locals.query as z.infer<typeof optionsQuerySchema>;
    res.status(200).json(await usersService.listUserOptions(role));
  },
);

usersRouter.get('/users/:id', ...adminOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'User');
  res.status(200).json(await usersService.getUser(id));
});

usersRouter.post('/users', ...adminOnly, validate(createUserRequestSchema), async (req, res) => {
  const input = req.body as CreateUserRequest;
  const result = await usersService.createUser(req.auth!.userId, input);
  res.status(201).json(result);
});

usersRouter.patch(
  '/users/:id',
  ...adminOnly,
  validate(updateUserRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'User');
    const input = req.body as UpdateUserRequest;
    res.status(200).json(await usersService.updateUser(req.auth!.userId, id, input));
  },
);

usersRouter.post('/users/:id/password-reset', ...adminOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'User');
  res.status(200).json(await usersService.resetPassword(req.auth!.userId, id));
});

// Ends all of someone's sessions (F-27): they must log in again.
usersRouter.delete('/users/:id/sessions', ...adminOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'User');
  await usersService.endSessions(req.auth!.userId, id);
  res.status(204).end();
});

// Switches someone's two-factor login off (lost phone, ADR-010): they set it up again.
usersRouter.delete('/users/:id/two-factor', ...adminOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'User');
  const user = await twoFactorService.resetByAdmin(req.auth!.userId, id);
  res.status(200).json(usersService.toUser(user));
});
