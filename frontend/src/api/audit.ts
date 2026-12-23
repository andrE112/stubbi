import { DEFAULT_PAGE_SIZE, auditLogEntrySchema, pageSchema } from '@stubbi/shared';
import type { AuditLogEntry, AuditLogQuery, Page } from '@stubbi/shared';
import { apiFetch } from './client.ts';

const auditPageSchema = pageSchema(auditLogEntrySchema);

/** GET /api/audit-log: the audit log, filtered and sorted (F-28). Admins only. */
export function listAuditLog(
  query: AuditLogQuery,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<Page<AuditLogEntry>> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  // Only the filters that are set go into the address.
  for (const [name, value] of Object.entries(query)) {
    if (value) params.set(name, value);
  }
  return apiFetch(`/audit-log?${params.toString()}`, auditPageSchema);
}
