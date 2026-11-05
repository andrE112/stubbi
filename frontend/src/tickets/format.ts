import type { Person, TicketGroup } from '@stubbi/shared';

// Dates as the API sends them are ISO strings ("2026-11-03T09:30:00.000Z").
// These show them in the reader's own language and time zone.

export function formatDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString();
}

export function formatDateTime(isoDate: string): string {
  return new Date(isoDate).toLocaleString();
}

/** A file size for people: "512 B", "48 KB", "2.5 MB" (1 KB = 1024 bytes). */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  // Number(...) drops a trailing ".0": "10 MB" instead of "10.0 MB".
  return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
}

/**
 * Who works on a ticket, in one line: the people assigned one by one, then each group
 * with its current members in brackets, e.g. "Sam Support, Network team (Ada Admin, Bo
 * Builder)". "Unassigned" when there is nobody and no group.
 */
export function formatAssignees(assignees: Person[], groups: TicketGroup[]): string {
  const parts = [
    ...assignees.map((person) => person.fullName),
    ...groups.map((group) =>
      group.members.length > 0
        ? `${group.name} (${group.members.map((member) => member.fullName).join(', ')})`
        : group.name,
    ),
  ];
  return parts.length > 0 ? parts.join(', ') : 'Unassigned';
}
