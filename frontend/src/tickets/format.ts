// Dates as the API sends them are ISO strings ("2026-11-03T09:30:00.000Z").
// These show them in the reader's own language and time zone.

export function formatDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString();
}

export function formatDateTime(isoDate: string): string {
  return new Date(isoDate).toLocaleString();
}
