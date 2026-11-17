import { reportOverviewSchema, reportSummarySchema } from '@stubbi/shared';
import type { ReportOverview, ReportRange, ReportSummary } from '@stubbi/shared';
import { saveFile } from './attachments.ts';
import { apiFetch, apiRequest } from './client.ts';

// Wrappers around the /api/reports endpoints (F-16, F-17, docs/api-conventions.md).
// Admins only: the API answers everybody else with 403.

/** GET /api/reports/overview: how things stand now, for the admin dashboard. */
export function getReportOverview(): Promise<ReportOverview> {
  return apiFetch('/reports/overview', reportOverviewSchema);
}

function rangeQuery(range: ReportRange): string {
  return new URLSearchParams(range).toString();
}

/** GET /api/reports/summary: what happened in a range of days (both included). */
export function getReportSummary(range: ReportRange): Promise<ReportSummary> {
  return apiFetch(`/reports/summary?${rangeQuery(range)}`, reportSummarySchema);
}

/**
 * GET /api/reports/tickets.csv, saved as a file: the tickets created in the range. It is
 * fetched like any request (a plain link could not send the login) and then handed to
 * the browser as a download, as api/attachments.ts explains. The API names the file, in
 * its "Content-Disposition" header (attachment; filename="stubbi-tickets-….csv").
 */
export async function downloadTicketsCsv(range: ReportRange): Promise<void> {
  const response = await apiRequest(`/reports/tickets.csv?${rangeQuery(range)}`);
  const named = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '');
  saveFile(await response.blob(), named?.[1] ?? 'stubbi-tickets.csv');
}
