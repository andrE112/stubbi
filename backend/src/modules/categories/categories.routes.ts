// GET/POST /categories, PATCH /categories/:id (F-05, docs/api-conventions.md §2).
import { Router } from 'express';
import { z } from 'zod';
import type { CreateCategoryRequest, UpdateCategoryRequest } from '@stubbi/shared';
import { createCategoryRequestSchema, updateCategoryRequestSchema } from '@stubbi/shared';
import { parseIdParam } from '../../lib/params.ts';
import { requireAuth, requirePasswordChanged, requireRole } from '../../middleware/require-auth.ts';
import { validate, validateQuery } from '../../middleware/validate.ts';
import * as categoriesService from './categories.service.ts';

export const categoriesRouter = Router();

// The same order as everywhere: 401, then PASSWORD_CHANGE_REQUIRED, then the role check.
const loggedIn = [requireAuth, requirePasswordChanged];
const adminOnly = [...loggedIn, requireRole('ADMIN')];

// `?includeInactive=true`. Query values always arrive as strings, so "true" and "false"
// are turned into booleans here. Only the list endpoint uses this, so it lives here and
// not in shared/.
const listQuerySchema = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

categoriesRouter.get(
  '/categories',
  ...loggedIn,
  validateQuery(listQuerySchema),
  async (req, res) => {
    const { includeInactive } = res.locals.query as z.output<typeof listQuerySchema>;
    // Not paginated: there are only a handful of categories (docs/api-conventions.md §3).
    res.status(200).json(await categoriesService.listCategories(req.auth!.role, includeInactive));
  },
);

categoriesRouter.post(
  '/categories',
  ...adminOnly,
  validate(createCategoryRequestSchema),
  async (req, res) => {
    const input = req.body as CreateCategoryRequest;
    res.status(201).json(await categoriesService.createCategory(req.auth!.userId, input));
  },
);

categoriesRouter.patch(
  '/categories/:id',
  ...adminOnly,
  validate(updateCategoryRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Category');
    const input = req.body as UpdateCategoryRequest;
    res.status(200).json(await categoriesService.updateCategory(req.auth!.userId, id, input));
  },
);
