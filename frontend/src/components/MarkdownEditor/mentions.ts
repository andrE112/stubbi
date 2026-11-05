// The @-mentions of the Markdown editor (MarkdownEditor.tsx): typing "@" offers the people
// of the ticket, and picking one writes a mention into the text.
//
// A mention is a Markdown link with its own kind of address: [@Sam Support](mention:3).
// The text says who it is, the number is the person's id, so a later step can notify them
// (Step 7). Markdown.tsx shows such a link as a highlighted name instead of a link.
// Like formatting.ts, these functions only work on text, which keeps them easy to test.

/** Somebody who can be mentioned. */
export type MentionCandidate = { id: number; fullName: string };

/** The "@..." being typed: where its "@" is, and what follows it up to the cursor. */
export type MentionQuery = { start: number; query: string };

/** At most this many people are suggested at once. */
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

/** The people to suggest for what was typed, in the order they were given, at most 8. */
export function suggestPeople(candidates: MentionCandidate[], query: string): MentionCandidate[] {
  return candidates
    .filter((person) => matchesName(person.fullName, query))
    .slice(0, MAX_SUGGESTIONS);
}

/**
 * The text a picked person becomes: [@Sam Support](mention:3). A bracket or backslash in
 * the name gets a backslash in front, so it can't end the link text early.
 */
export function mentionToken(person: MentionCandidate): string {
  const name = person.fullName.replace(/[[\]\\]/g, '\\$&');
  return `[@${name}](mention:${person.id})`;
}
