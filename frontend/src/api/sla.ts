import { categorySlaListSchema, categorySlaSchema, slaTargetListSchema } from '@stubbi/shared';
import type { CategorySla, SlaTarget, UpdateSlaTargetsRequest } from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the /api/sla-targets endpoints (F-18, docs/api-conventions.md). Admins only.

/** GET /api/sla-targets: the four targets of the default table, Urgent first. */
export function getSlaTargets(): Promise<SlaTarget[]> {
  return apiFetch('/sla-targets', slaTargetListSchema);
}

/** PUT /api/sla-targets: all four at once; answers with what was saved. */
export function setSlaTargets(data: UpdateSlaTargetsRequest): Promise<SlaTarget[]> {
  return apiFetch('/sla-targets', slaTargetListSchema, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

// A category's own table (ADR-013).

/** GET /api/sla-targets/categories: every category with its own table, by name. */
export function getCategorySlaTargets(): Promise<CategorySla[]> {
  return apiFetch('/sla-targets/categories', categorySlaListSchema);
}

/** PUT /api/sla-targets/categories/:id: gives a category its own table, or replaces it. */
export function setCategorySlaTargets(
  categoryId: number,
  data: UpdateSlaTargetsRequest,
): Promise<CategorySla> {
  return apiFetch(`/sla-targets/categories/${categoryId}`, categorySlaSchema, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

// A 204 answer has no body to check.
const noContent = { parse: () => undefined };

/** DELETE /api/sla-targets/categories/:id: the category uses the default table again. */
export function removeCategorySlaTargets(categoryId: number): Promise<void> {
  return apiFetch<void>(`/sla-targets/categories/${categoryId}`, noContent, { method: 'DELETE' });
}
