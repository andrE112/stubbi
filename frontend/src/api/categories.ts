import { categorySchema } from '@stubbi/shared';
import type { Category, CreateCategoryRequest, UpdateCategoryRequest } from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the /api/categories endpoints.

// Every Zod schema can wrap itself into an array schema with `.array()`.
const categoryListSchema = categorySchema.array();

/**
 * GET /api/categories. The admin screen passes `includeInactive` to also see
 * the deactivated ones, which are normally hidden.
 */
export function listCategories(options: { includeInactive?: boolean } = {}): Promise<Category[]> {
  const query = options.includeInactive ? '?includeInactive=true' : '';
  return apiFetch(`/categories${query}`, categoryListSchema);
}

/** POST /api/categories. */
export function createCategory(data: CreateCategoryRequest): Promise<Category> {
  return apiFetch('/categories', categorySchema, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

/** PATCH /api/categories/:id: rename it, (de)activate it, or both. */
export function updateCategory(id: number, data: UpdateCategoryRequest): Promise<Category> {
  return apiFetch(`/categories/${id}`, categorySchema, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}
