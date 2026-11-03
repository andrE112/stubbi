import { pageSchema, temporaryPasswordResponseSchema, userSchema } from '@stubbi/shared';
import type {
  CreateUserRequest,
  Page,
  Role,
  TemporaryPasswordResponse,
  UpdateUserRequest,
  User,
} from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the admin's /api/users endpoints (docs/api-conventions.md §3).
// Each one only builds the request and lets the shared Zod schema check the answer.

// The list answer is an object with `items`, `page`, `pageSize` and `total`;
// pageSchema() builds the matching schema for any item type.
const userPageSchema = pageSchema(userSchema);

/** The filters the user list understands. Anything left out is not filtered. */
export type UserFilters = {
  q?: string;
  role?: Role;
  isActive?: boolean;
  page?: number;
};

/** GET /api/users, e.g. `/users?q=ada&role=ADMIN&page=2`. */
export function listUsers(filters: UserFilters = {}): Promise<Page<User>> {
  // URLSearchParams takes care of escaping, so a search text like "a&b" stays safe.
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.role) params.set('role', filters.role);
  if (filters.isActive !== undefined) params.set('isActive', String(filters.isActive));
  // Page 1 is what the API assumes when `page` is missing, so it is left out.
  if (filters.page && filters.page > 1) params.set('page', String(filters.page));

  const query = params.toString();
  return apiFetch(query ? `/users?${query}` : '/users', userPageSchema);
}

/** POST /api/users. The answer holds the temporary password, which the API shows only once. */
export function createUser(data: CreateUserRequest): Promise<TemporaryPasswordResponse> {
  return apiFetch('/users', temporaryPasswordResponseSchema, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

/** PATCH /api/users/:id. Send only the fields that change. */
export function updateUser(id: number, data: UpdateUserRequest): Promise<User> {
  return apiFetch(`/users/${id}`, userSchema, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

/** POST /api/users/:id/password-reset. Sets a new temporary password, shown only once. */
export function resetUserPassword(id: number): Promise<TemporaryPasswordResponse> {
  return apiFetch(`/users/${id}/password-reset`, temporaryPasswordResponseSchema, {
    method: 'POST',
  });
}
