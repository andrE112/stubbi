import type { ApiErrorDetail } from './client.ts';

// Forms need to show one error message next to the field it belongs to. Both the
// API (VALIDATION_ERROR's `details`) and Zod's own client-side check describe a
// problem the same way, as a `path` (the field name) and a `message`. This turns
// either one into a lookup by field name, e.g. { email: "Enter a valid email address." }.
export type FieldErrors = Record<string, string>;

export function toFieldErrors(details: ApiErrorDetail[] | undefined): FieldErrors {
  const fieldErrors: FieldErrors = {};
  for (const detail of details ?? []) {
    fieldErrors[detail.path] = detail.message;
  }
  return fieldErrors;
}

// The shape Zod's safeParse gives on failure: `error.issues`, each with a `path`
// array (just one field name, for the flat forms in this app) and a `message`.
type ZodIssue = { path: PropertyKey[]; message: string };

export function zodIssuesToDetails(issues: ZodIssue[]): ApiErrorDetail[] {
  return issues.map((issue) => ({ path: String(issue.path[0] ?? ''), message: issue.message }));
}
