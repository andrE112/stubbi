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
 * A duration given in hours, for people: "under 1 hour", "5.5 hours", "3.2 days" (from two
 * days on). Used for the averages in the profile statistics.
 */
export function formatHours(hours: number): string {
  // Rounded first, then the unit is chosen, so 47.96 hours reads "2 days", not "48 hours".
  const rounded = Number(hours.toFixed(1));
  if (rounded < 1) return 'under 1 hour';
  if (rounded < 48) return `${rounded} ${rounded === 1 ? 'hour' : 'hours'}`;
  return `${Number((rounded / 24).toFixed(1))} days`;
}

/** How long ago something started, in whole days: "today", "1 day", "12 days". */
export function formatAge(isoDate: string, now = new Date()): string {
  const days = Math.floor((now.getTime() - Date.parse(isoDate)) / (24 * 60 * 60 * 1000));
  if (days < 1) return 'today';
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

// Intl.RelativeTimeFormat is the browser's own "5 minutes ago" formatter. `numeric: 'auto'`
// lets it say "yesterday" instead of "1 day ago". English, like the rest of the app's words.
const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/**
 * How long ago something happened, for a list of news: "just now", "5 minutes ago",
 * "2 hours ago", "yesterday", "3 days ago", and the date once it is over a week old.
 */
export function formatTimeAgo(isoDate: string, now = new Date()): string {
  return relativeTimeAgo(isoDate, now) ?? formatDate(isoDate);
}

/**
 * The same inside a sentence, after a word like "updated" or "created": "3 days ago", but
 * "on 4/11/2026" for a date, so it reads "created on 4/11/2026".
 */
export function formatTimeAgoInSentence(isoDate: string, now = new Date()): string {
  return relativeTimeAgo(isoDate, now) ?? `on ${formatDate(isoDate)}`;
}

/** "5 minutes ago" and the like for up to a week back; null for anything older. */
function relativeTimeAgo(isoDate: string, now: Date): string | null {
  const minutes = Math.floor((now.getTime() - Date.parse(isoDate)) / (60 * 1000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return relativeTime.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relativeTime.format(-hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days <= 7) return relativeTime.format(-days, 'day');
  return null;
}
