import {
  DEFAULT_PAGE_SIZE,
  pageSchema,
  createUserResponseSchema,
  userListItemSchema,
  userOptionSchema,
  userSchema,
} from '@stubbi/shared';
import type {
  CreateUserRequest,
  Page,
  Role,
  CreateUserResponse,
  UpdateUserRequest,
  User,
  UserOption,
  UserSortField,
  UserListItem,
} from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the admin's /api/users endpoints (docs/api-conventions.md §3).
// Each one only builds the request and lets the shared Zod schema check the answer.

// The list answer is an object with `items`, `page`, `pageSize` and `total`;
// pageSchema() builds the matching schema for any item type.
// The list's items also say whether the person is online (F-27).
const userPageSchema = pageSchema(userListItemSchema);

/** The filters the user list understands. Anything left out is not filtered. */
export type UserFilters = {
  q?: string;
  role?: Role;
  isActive?: boolean;
  sort?: UserSortField;
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
};

/** GET /api/users, e.g. `/users?q=ada&role=ADMIN&page=2`. */
export function listUsers(filters: UserFilters = {}): Promise<Page<UserListItem>> {
  // URLSearchParams takes care of escaping, so a search text like "a&b" stays safe.
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.role) params.set('role', filters.role);
  if (filters.isActive !== undefined) params.set('isActive', String(filters.isActive));
  if (filters.sort) params.set('sort', filters.sort);
  if (filters.order) params.set('order', filters.order);
  // Page 1 is what the API assumes when `page` is missing, so it is left out.
  if (filters.page && filters.page > 1) params.set('page', String(filters.page));
  // The usual page size is what the API assumes when it is missing, so it is left out too.
  if (filters.pageSize && filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set('pageSize', String(filters.pageSize));
  }

  const query = params.toString();
  return apiFetch(query ? `/users?${query}` : '/users', userPageSchema);
}

/**
 * POST /api/users. The person gets an email with a link to choose their password (ADR-012);
 * the answer says whether it went out. No password is ever sent back.
 */
export function createUser(data: CreateUserRequest): Promise<CreateUserResponse> {
  return apiFetch('/users', createUserResponseSchema, {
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

/**
 * GET /api/users/options?role=SUPPORT&role=ADMIN: the people for a dropdown (staff only).
 * Repeating `role` means "any of these roles".
 */
export function listUserOptions(roles: Role[]): Promise<UserOption[]> {
  const params = new URLSearchParams();
  for (const role of roles) params.append('role', role);
  return apiFetch(`/users/options?${params.toString()}`, userOptionSchema.array());
}

/** DELETE /api/users/:id/two-factor: switches someone's two-factor login off (lost phone). */
export function resetUserTwoFactor(id: number): Promise<User> {
  return apiFetch(`/users/${id}/two-factor`, userSchema, { method: 'DELETE' });
}

// A 204 answer has no body to check.
const noContent = { parse: () => undefined };

/** DELETE /api/users/:id/sessions: logs someone out everywhere (F-27). */
export function endUserSessions(id: number): Promise<void> {
  return apiFetch<void>(`/users/${id}/sessions`, noContent, { method: 'DELETE' });
}

/**
 * POST /api/users/:id/password-reset (ADR-012): emails the person a link to choose a new
 * password; their old one and their sessions stop at once. Answers the user.
 */
export function resetUserPassword(id: number): Promise<User> {
  return apiFetch(`/users/${id}/password-reset`, userSchema, {
    method: 'POST',
  });
}
