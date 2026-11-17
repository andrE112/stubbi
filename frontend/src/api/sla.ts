import { slaTargetListSchema } from '@stubbi/shared';
import type { SlaTarget, UpdateSlaTargetsRequest } from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the /api/sla-targets endpoints (F-18, docs/api-conventions.md). Admins only.

/** GET /api/sla-targets: the four targets, Urgent first. */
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
