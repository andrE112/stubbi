// The @-mentions of the Markdown editor (MarkdownEditor.tsx): typing "@" offers the people
// of the ticket (and groups, @all, @Support, @Admin), and picking one writes a mention into
// the text.
//
// A mention is a Markdown link with its own kind of address: [@Sam Support](mention:3),
// [@Network team](mention:group:3) and so on (shared/src/mentions.ts). The text says who
// it is, the address says who is meant, so a later step can notify them (Step 7).
// Markdown.tsx shows such a link as a highlighted name instead of a link.
// Like formatting.ts, these functions only work on text, which keeps them easy to test.

/**
 * Somebody (or a group of people) who can be mentioned. The editor doesn't need to know
 * which kind it is: tickets/mentionCandidates.ts builds the list.
 */
export type MentionCandidate = {
  /** Unique within the list, e.g. "person-3" or "group-2". */
  key: string;
  /** What is shown, searched and written after the "@": "Sam Support". */
  name: string;
  /** Who is meant: "mention:3", "mention:group:2", "mention:all", ... */
  address: string;
  /** A short explanation shown after the name, e.g. "Group". */
  detail?: string;
};

/** The "@..." being typed: where its "@" is, and what follows it up to the cursor. */
export type MentionQuery = { start: number; query: string };

/** At most this many suggestions are shown at once. */
export const MAX_SUGGESTIONS = 8;

/**
 * Finds the "@word" the cursor is in, if any. The "@" must start the text or follow a
 * space or line break, so an email address ("mail@example.com") doesn't count. Spaces
 * after the "@" are allowed ("@Sam Su"), line breaks are not.
 */
export function findMentionQuery(text: string, cursor: number): MentionQuery | null {
  const lineStart = text.lastIndexOf('\n', cursor - 1) + 1;
  const at = text.lastIndexOf('@', cursor - 1);
  if (at < lineStart) return null;
  if (at > 0 && !/\s/.test(text[at - 1] ?? '')) return null;
  return { start: at, query: text.slice(at + 1, cursor) };
}

/**
 * Whether a name fits what was typed: the start of any of its words, ignoring upper and
 * lower case. "su" finds "Sam Support", and so does "sam su"; "am" finds nobody.
 */
export function matchesName(fullName: string, query: string): boolean {
  const words = fullName.toLowerCase().split(' ');
  const wanted = query.toLowerCase();
  return words.some((_, index) => words.slice(index).join(' ').startsWith(wanted));
}

/** The candidates to suggest for what was typed, in the order they were given, at most 8. */
export function suggestMentions(candidates: MentionCandidate[], query: string): MentionCandidate[] {
  return candidates
    .filter((candidate) => matchesName(candidate.name, query))
    .slice(0, MAX_SUGGESTIONS);
}

/**
 * The text a picked candidate becomes: [@Sam Support](mention:3). A bracket or backslash
 * in the name gets a backslash in front, so it can't end the link text early.
 */
export function mentionToken(candidate: MentionCandidate): string {
  const name = candidate.name.replace(/[[\]\\]/g, '\\$&');
  return `[@${name}](${candidate.address})`;
}

/**
 * A version of a candidate's key that is safe in an element's id: letters, digits, "-"
 * and "_" stay, anything else becomes "-".
 */
export function safeIdPart(key: string): string {
  return key.replace(/[^A-Za-z0-9_-]/g, '-');
}
